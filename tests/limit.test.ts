import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import nodemailer from "nodemailer";

process.env.DATABASE_URL = `file:${fs.mkdtempSync(path.join(os.tmpdir(), "limit-"))}/t.db`;
Object.assign(process.env, { CRON_SECRET: "x", APP_URL: "https://example.test", GMAIL_ADDRESS: "me@example.test", GMAIL_APP_PASSWORD: "x" });

// A pretend Gmail: remembers who each email went to, and can be told to fail.
const went: string[] = [];
let down = false;
nodemailer.createTransport = (() => ({
  sendMail: async (m: { to: string }) => {
    if (down) throw new Error("Gmail is down");
    went.push(m.to);
    return { messageId: `<${went.length}@example.test>` };
  },
})) as unknown as typeof nodemailer.createTransport;

const load = async () => ({
  ...(await import("../lib/db")), ...(await import("../lib/businesses")), ...(await import("../lib/limit")), ...(await import("../lib/send")),
  ...(await import("../lib/mail")), ...(await import("../lib/autopilot")), ...(await import("../lib/settings")), ...(await import("../lib/home")),
});
const at = (iso: string) => ({ apis: ["Date" as const], now: new Date(iso) });

/** A fresh day with `n` approved leads, Live and Autopilot on. */
async function ready(n: number) {
  const m = await load();
  await m.run("DELETE FROM businesses"); await m.run("DELETE FROM events"); await m.run("DELETE FROM sends");
  for (const [k, v] of Object.entries({ live_sending: "1", autopilot: "1", my_phone: "1", mailing_address_line1: "1 Main St" })) await m.setSetting(k, v);
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(await m.insertBusiness({ name: `Shop ${i}`, profile: "home", tracks: "systems", email: `hi@shop${i}.example`, listed_website: `https://shop${i}.example`, status: "approved" }));
  await m.run("UPDATE businesses SET ok_to_send=1");
  went.length = 0; down = false;
  return { ...m, ids };
}

test("the steps: 10 now, 15 from January 5, 20 from January 12, by New York's date", async () => {
  const { dailyLimit, nextStep } = await load();
  const on = (iso: string) => dailyLimit(new Date(iso));
  assert.equal(on("2026-12-27T15:00:00Z"), 0, "a clock that is far off sends nothing");
  assert.deepEqual([on("2026-12-30T15:00:00Z"), on("2027-01-05T04:30:00Z"), on("2027-01-05T15:00:00Z")], [10, 10, 15]);
  assert.deepEqual([on("2027-01-12T04:30:00Z"), on("2027-01-12T15:00:00Z"), on("2027-06-01T15:00:00Z")], [15, 20, 20]);
  assert.deepEqual([nextStep(new Date("2026-12-30T15:00:00Z"))?.max, nextStep(new Date("2027-02-01T15:00:00Z"))], [15, null]);
});

test("sending by hand stops at the limit, says why, and starts again the next day", async (t) => {
  t.mock.timers.enable(at("2027-01-05T15:00:00Z"));
  const { sendApproved, ids } = await ready(18);
  const r = await sendApproved();
  assert.deepEqual([r.emailed, r.skipped.length, r.errors.length, r.limited, went.length], [15, 3, 0, true, 15]);
  assert.match(r.skipped[0].reason, /today's limit of 15 emails is used up/);
  // The Send button on one lead goes the same way.
  assert.equal((await sendApproved([ids[17]])).emailed, 0);
  assert.equal(went.length, 15);
  t.mock.timers.setTime(new Date("2027-01-06T15:00:00Z").getTime());
  assert.equal((await sendApproved()).emailed, 3);
});

test("the timer stops asking for more once the day is full", async (t) => {
  t.mock.timers.enable(at("2027-01-05T15:00:00Z"));
  const { autoSend } = await ready(18);
  let runs = 0, more = true;
  while (more && runs < 10) (more = (await autoSend()).more), runs++;
  assert.deepEqual([went.length, runs], [15, 4]);
});

test("follow ups share the limit, and the ones left stay due without an error", async (t) => {
  t.mock.timers.enable(at("2027-01-13T15:00:00Z"));
  const { sendDueFollowups, takePlace, all, run } = await ready(5);
  await run("UPDATE businesses SET status='contacted', channel='email', contacted_at='2027-01-06 15:00:00', follow_up_at='2027-01-11'");
  for (let i = 0; i < 18; i++) await takePlace();
  assert.deepEqual(await sendDueFollowups(5), { sent: 2, more: false });
  assert.deepEqual(await sendDueFollowups(5), { sent: 0, more: false });
  assert.equal(went.length, 2);
  assert.equal((await all("SELECT 1 FROM businesses WHERE followups_sent=0")).length, 3);
  assert.equal((await all("SELECT 1 FROM events WHERE type='error'")).length, 0);
});

test("two sends at the same moment can't share the last place", async (t) => {
  t.mock.timers.enable(at("2027-01-05T15:00:00Z"));
  const { takePlace, usedToday } = await ready(0);
  const r = await Promise.allSettled(Array.from({ length: 40 }, () => takePlace()));
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 15);
  assert.equal(await usedToday(), 15);
});

test("a send that failed keeps its place", async (t) => {
  t.mock.timers.enable(at("2027-01-05T15:00:00Z"));
  const { sendApproved, usedToday } = await ready(1);
  down = true;
  const r = await sendApproved();
  assert.deepEqual([r.emailed, r.errors.length, await usedToday()], [0, 1, 1]);
});

test("notes to Anthony and practice copies never use a place, and still go out on a full day", async (t) => {
  t.mock.timers.enable(at("2027-01-05T15:00:00Z"));
  const { notifySelf, sendApproved, setSetting, takePlace, usedToday } = await ready(2);
  for (let i = 0; i < 15; i++) await takePlace();
  await notifySelf("A business replied", "Hello");
  await setSetting("live_sending", "0");
  assert.equal((await sendApproved()).tests, 2);
  assert.deepEqual([went, await usedToday()], [["me@example.test", "me@example.test", "me@example.test"], 15]);
});

test("home shows the places used and calls a full day a block", async (t) => {
  t.mock.timers.enable(at("2027-01-05T15:00:00Z"));
  const { homeNumbers, getSettings, takePlace } = await ready(0);
  for (let i = 0; i < 14; i++) await takePlace();
  const h = await homeNumbers(await getSettings());
  assert.deepEqual([h.sent.used, h.sent.limit, h.sent.next, h.blocked.list.length], [14, 15, "Goes up to 20 on Jan 12", 0]);
  await takePlace();
  assert.match((await homeNumbers(await getSettings())).blocked.list[0].reason, /^Today's limit of 15 emails is used up\.$/);
});

test("every email leaves through lib/mail.ts, after it took a place", () => {
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : [`${dir}/${f.name}`]));
  const uses = [...files("lib"), ...files("app"), ...files("components"), ...files("scripts"), ...files("cloudflare")].filter((f) => /from "nodemailer"|require\("nodemailer"\)|createTransport/.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(uses, ["lib/mail.ts"]);
  const src = fs.readFileSync("lib/mail.ts", "utf8");
  assert.ok(src.indexOf("await takePlace()") > 0 && src.indexOf("await takePlace()") < src.indexOf("getTransporter().sendMail"));
});

// Last, because it breaks the count for good.
test("if the count can't be read, no business gets an email by any route, and home says so", async (t) => {
  t.mock.timers.enable(at("2027-01-13T15:00:00Z"));
  const { autoSend, homeNumbers, getSettings, run, sendApproved, sendDueFollowups, sendMail, notifySelf, ids } = await ready(3);
  await run("UPDATE businesses SET status='contacted', channel='email', contacted_at='2027-01-06 15:00:00', follow_up_at='2027-01-11' WHERE id=?", [ids[2]]);
  await run("DROP TABLE sends");
  const r = await sendApproved();
  assert.deepEqual([r.emailed, r.skipped.length, r.limited], [0, 2, true]);
  assert.match(r.skipped[0].reason, /can't be read, so nothing is sent/);
  assert.equal(((await autoSend()) as { emailed: number }).emailed, 0);
  assert.deepEqual(await sendDueFollowups(), { sent: 0, more: false });
  await assert.rejects(sendMail({ to: "hi@shop0.example", subject: "s", text: "t", fromName: "A" }), /can't be read/);
  await assert.rejects(sendMail({ to: "me@example.test, hi@shop0.example", subject: "s", text: "t", fromName: "A" }), /can't be read/);
  assert.deepEqual(went, []);
  await notifySelf("Still works", "x");
  assert.deepEqual(went, ["me@example.test"]);
  const h = await homeNumbers(await getSettings());
  assert.equal(h.sent.used, null);
  assert.match(h.blocked.list[0].reason, /can't be read, so nothing is sent/);
});
