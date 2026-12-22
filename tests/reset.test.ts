import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanEmail, emailIssue } from "../lib/email-gate";

const lead = { name: "NJ Cleaning LLC", listed_website: "https://www.njcleaning.example", email_note: null, email_confirmed: 0 };

test("the address check stops both Dec 22 mistakes", () => {
  assert.match(emailIssue({ ...lead, email: "mailto.info@njcleaning.example" })!.reason, /"mailto" stuck on the front/);
  assert.match(emailIssue({ ...lead, email: "mailto:info@njcleaning.example" })!.reason, /"mailto" stuck on the front/);
  assert.equal(cleanEmail("mailto.Info@NJCleaning.example?subject=hi"), "info@njcleaning.example");
  const diner = { name: "Surfside West Diner", listed_website: null, email_note: "on their website", email_confirmed: 0 };
  assert.match(emailIssue({ ...diner, email: "orders@centennialwine.example" })!.reason, /another business's address, not Surfside West Diner's/);
  assert.equal(emailIssue({ ...lead, email: "info@njcleaning.example" }), null);
});

test("a personal mailbox counts only once it was seen on their site or you confirmed it", () => {
  const b = { ...lead, email: "someone@aol.com" };
  assert.match(emailIssue(b)!.reason, /personal aol\.com address/);
  assert.equal(emailIssue({ ...b, email_note: "on their website" }), null);
  assert.equal(emailIssue({ ...b, email_confirmed: 1 }), null);
});

test("reset deletes every sample, keeps every lead, and ends old links; Approve all takes only what passed", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reset-"));
  Object.assign(process.env, { DATABASE_URL: `file:${dir}/t.db`, CRON_SECRET: "x", APP_URL: "https://example.test", GMAIL_ADDRESS: "me@example.test", GMAIL_APP_PASSWORD: "x" });
  const { run, all, one } = await import("../lib/db");
  const { insertBusiness, getBySlug } = await import("../lib/businesses");
  const { resetSamples, saveBuild, saveQa, saveShot } = await import("../lib/worker-jobs");
  const { decisionLink, checkDecision, approveAllLink, checkApproveAll } = await import("../lib/sign");
  const { readySplit, approveAll } = await import("../lib/ready");
  type B = import("../lib/types").Business;

  const add = async (name: string, email: string | null, status = "approved") => {
    const id = await insertBusiness({ name, profile: "home", email, status, phone: "(609) 000-0000", city: "Ocean City" });
    if (status === "approved") {
      await saveBuild(id, `<h1>${name}</h1>`, "n");
      await run("UPDATE businesses SET custom_html='<old>', custom_built_at='2026-12-20 10:00:00', qa_status='passed', qa_score=9, ok_to_send=1 WHERE id=?", [id]);
      await saveShot(id, "sample_mobile", "x");
    }
    return id;
  };
  const a = await add("Harbor Painting", "hi@harborpainting.example");
  await add("Plain Lead", null, "new");
  const sentTo = await add("Already Contacted", "hi@alreadycontacted.example");
  await run("UPDATE businesses SET status='contacted' WHERE id=?", [sentTo]);
  const old = (await one<B>("SELECT * FROM businesses WHERE id=?", [a]))!;
  const link = new URL(decisionLink("https://example.test", old, "approve"));
  const good = (b: B | null) => checkDecision(b, "approve", Number(link.searchParams.get("exp")), link.searchParams.get("sig")!);
  assert.equal(good(old), true);

  const contact = "SELECT id, name, email, phone, city, notes FROM businesses ORDER BY id";
  const before = await all(contact);
  const r = await resetSamples();
  assert.deepEqual([r.leadsBefore, r.leadsAfter, r.deleted.map((d) => d.name)], [3, 3, ["Harbor Painting"]]);
  assert.deepEqual(await all(contact), before);
  const now = (await one<B>("SELECT * FROM businesses WHERE id=?", [a]))!;
  assert.deepEqual([now.status, now.custom_html, now.qa_status, now.ok_to_send], ["new", null, null, 0]);
  assert.equal(await getBySlug(old.slug), null);
  assert.equal((await one<{ n: number }>("SELECT count(*) AS n FROM shots WHERE business_id=?", [a]))!.n, 0);
  assert.equal(good(now), false);
  assert.equal((await one<B>("SELECT * FROM businesses WHERE id=?", [sentTo]))!.custom_html, "<old>");

  // Rebuilt: a new link works, the old one still doesn't.
  await saveBuild(a, "<new>", "n", "brief", true);
  await saveQa(a, true, "Score 7/10", 7);
  assert.equal((await one<B>("SELECT * FROM businesses WHERE id=?", [a]))!.qa_status, "failed", "7 is below the bar even if marked as a pass");
  await saveBuild(a, "<new>", "n", "brief", true);
  await saveQa(a, true, "Score 9/10", 9);
  assert.equal(good(await one<B>("SELECT * FROM businesses WHERE id=?", [a])), false);

  const wrong = await add("Harbor Diner", "orders@centennialwine.example");
  const none = await add("Corner Bakery", null);
  await run("UPDATE businesses SET ok_to_send=0");
  const split = await readySplit();
  assert.deepEqual(split.go.map((b) => b.id), [a]);
  assert.deepEqual(split.out.map((o) => o.b.id).sort(), [wrong, none].sort());
  const res = await approveAll("test", 0); // 0 per call: approves, sends nothing
  assert.deepEqual(res.approved, ["Harbor Painting"]);
  assert.equal(res.left.length, 2);
  assert.deepEqual((await all<{ id: number }>("SELECT id FROM businesses WHERE ok_to_send=1")).map((x) => x.id), [a]);

  const all1 = new URL(approveAllLink("https://example.test"));
  assert.equal(checkApproveAll(Number(all1.searchParams.get("exp")), all1.searchParams.get("sig")!), true);
  assert.equal(checkApproveAll(Number(all1.searchParams.get("exp")) + 1, all1.searchParams.get("sig")!), false);
});
