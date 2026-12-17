// Run: npx tsx tests/brief-guard.test.ts  (no Gmail or database needed)
import assert from "node:assert/strict";
process.env.GMAIL_ADDRESS = "owner@example.com";
process.env.GMAIL_APP_PASSWORD = "test-only";
process.env.DATABASE_URL = "file:/tmp/brief-guard-test.db";

async function main() {
  const { inBriefWindow } = await import("../lib/autopilot");
  const { guardBrief } = await import("../lib/brief-guard");

  // Brief window, New York time (Dec = EST, UTC-5)
  assert.equal(inBriefWindow(new Date("2026-12-16T06:06:00Z")), false, "1:06 AM ET is too early (the Dec 16 late GitHub run)");
  assert.equal(inBriefWindow(new Date("2026-12-17T12:07:00Z")), true, "7:07 AM ET sends");
  assert.equal(inBriefWindow(new Date("2026-12-18T01:59:00Z")), true, "8:59 PM ET still sends");
  assert.equal(inBriefWindow(new Date("2026-12-18T02:00:00Z")), false, "9 PM ET stops");

  // Fake Gmail: the brief sits in Trash, as on Dec 16 and 17.
  function fakeGmail(start: "INBOX" | "Trash" | "none") {
    const where = { box: start as string };
    const log: string[] = [];
    let current = "";
    const c = {
      connect: async () => {},
      logout: async () => {},
      list: async () => [{ path: "[Gmail]/Trash", specialUse: "\\Trash" }, { path: "INBOX" }],
      getMailboxLock: async (p: string) => { current = p === "[Gmail]/Trash" ? "Trash" : p; return { release() {} }; },
      search: async () => (current === where.box ? [42] : []),
      messageMove: async (_u: number[], to: string) => { log.push(`move ${current}->${to}`); where.box = to; return true; },
      messageFlagsAdd: async (_u: number[], f: string[]) => { log.push(`flag ${f.join()} in ${current}`); return true; },
    };
    return { c: c as never, log, where };
  }

  let g = fakeGmail("Trash");
  let r = await guardBrief("<brief@x>", () => g.c);
  assert.deepEqual(r, { checked: true, found: "inbox", rescued: true }, "trashed brief is moved back");
  assert.deepEqual(g.log, ["move Trash->INBOX", "flag \\Flagged in INBOX"]);
  assert.equal(g.where.box, "INBOX");

  g = fakeGmail("INBOX");
  r = await guardBrief("<brief@x>", () => g.c);
  assert.deepEqual(r, { checked: true, found: "inbox", rescued: false }, "brief already in inbox is only starred");
  assert.deepEqual(g.log, ["flag \\Flagged in INBOX"]);

  g = fakeGmail("none");
  r = await guardBrief("<brief@x>", () => g.c);
  assert.deepEqual(r, { checked: true, found: "missing", rescued: false }, "missing brief is reported");

  console.log("brief-guard tests passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
