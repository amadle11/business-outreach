import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATABASE_URL = `file:${fs.mkdtempSync(path.join(os.tmpdir(), "home-"))}/t.db`;
Object.assign(process.env, { CRON_SECRET: "x", APP_URL: "https://example.test", GMAIL_ADDRESS: "", GMAIL_APP_PASSWORD: "" });

const load = async () => ({
  ...(await import("../lib/db")), ...(await import("../lib/businesses")), ...(await import("../lib/home")),
  ...(await import("../lib/settings")), ...(await import("../lib/worker-jobs")),
});

test("an empty app says so instead of guessing", async () => {
  const { homeNumbers, getSettings } = await load();
  const h = await homeNumbers(await getSettings());
  assert.deepEqual([h.leads.found, h.leads.verified, h.built.n, h.passed.n, h.sent.today, h.sent.total, h.replies.n], [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([h.leads.latest, h.built.latest, h.passed.latest, h.sent.latest, h.replies.latest, h.replies.checked], [null, null, null, null, null, null]);
  assert.deepEqual(h.blocked.list.map((x) => x.name), ["Sending"], "practice mode is on by default, and that is a block");
});

test("the six numbers, each with what changed last", async () => {
  const { run, insertBusiness, logEvent, saveBuild, saveQa, homeNumbers, getSettings, setSetting } = await load();
  const add = (name: string, o: object = {}) => insertBusiness({ name, profile: "home", email: `hi@${name.toLowerCase().replace(/ /g, "")}.example`, listed_website: `https://${name.toLowerCase().replace(/ /g, "")}.example`, ...o });
  const good = await add("Good Site", { status: "queued" }), bad = await add("Bad Site", { status: "queued" }), lost = await add("Lost Mail", { status: "queued" });
  await add("Being Built", { status: "queued" });
  const sent = await add("Sent One", { status: "contacted" });
  await add("No Mail", { email: null });
  await add("Twin One", { email: "same@twin.example", listed_website: "https://twin.example" });
  await add("Twin Two", { email: "same@twin.example", listed_website: "https://twin.example" });
  await add("Set Aside", { status: "modern_site" });
  await add("Practice", { is_sample: true, status: "contacted" });
  await add("Demo Lead", { tracks: "systems", status: "approved" });
  for (const id of [good, bad, lost]) await saveBuild(id, "<x>", "n");
  await saveQa(good, true, "Good", 9);
  await saveQa(lost, true, "Good", 8);
  await run("UPDATE businesses SET email=NULL WHERE id=?", [lost]);
  await run("UPDATE businesses SET build_attempts=9 WHERE id=?", [bad]);
  await saveQa(bad, false, "Score 6/10 \u2014 the menu is cut off, write to someone@place.example", 6);
  await logEvent(sent, "email_sent", "Emailed");
  await run("INSERT INTO events (business_id, type, created_at) VALUES (?, 'followup_sent', datetime('now','-5 days'))", [sent]);
  await run("INSERT INTO events (business_id, type) SELECT id, 'email_sent' FROM businesses WHERE is_sample=1");

  const h = await homeNumbers(await getSettings());
  assert.equal(h.leads.found, 9, "not the one set aside, not the practice one");
  assert.deepEqual([h.leads.verified, h.leads.unsure], [5, 2], "two leads sharing an address are not verified");
  assert.match(h.leads.latest!.text, /, added$/);
  assert.deepEqual([h.built.n, h.built.building], [3, 1]);
  assert.deepEqual([h.passed.n, h.passed.needYes, h.passed.demos], [1, 1, 1], "a demo is never counted as a site that passed");
  assert.deepEqual([h.sent.today, h.sent.total], [1, 2], "practice sends don't count");
  assert.equal(h.sent.latest!.id, sent);
  assert.deepEqual(h.blocked.list.map((x) => x.name), ["Sending", "Bad Site", "Lost Mail"]);
  assert.match(h.blocked.list[1].reason, /held back: Score 6\/10, the menu is cut off, write to \[email\]/);
  assert.match(h.blocked.list[2].reason, /no email address/);
  assert.ok(h.blocked.latest!.at);

  await run("UPDATE businesses SET status='replied', needs_response=1, last_reply_at='2026-12-28 15:00:00' WHERE id=?", [sent]);
  await logEvent(sent, "reply", "Reply");
  await logEvent(good, "edit", "Email found: on their website");
  await run("UPDATE events SET created_at=datetime('now','+1 minute') WHERE detail LIKE 'Email found%'");
  await setSetting("last_inbox_check", "2026-12-28T16:00:00.000Z");
  const r = await homeNumbers(await getSettings());
  assert.equal(r.replies.n, 1);
  assert.deepEqual([r.replies.latest!.text, r.replies.latest!.at, r.replies.checked], ["Sent One, wrote back", "2026-12-28 15:00:00", "2026-12-28T16:00:00.000Z"]);
  assert.equal(r.leads.latest!.text, "Good Site, email address found");
});

test("sending is only called blocked while something really holds it", async (t) => {
  const { sendingOff, DEFAULTS } = await load();
  const env = { ...process.env };
  Object.assign(process.env, { GMAIL_ADDRESS: "me@example.test", GMAIL_APP_PASSWORD: "x" });
  const on = { ...DEFAULTS, live_sending: "1", autopilot: "1", my_phone: "1", mailing_address_line1: "1 Main St" };
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-04T15:00:00Z") });
  assert.deepEqual(sendingOff(on), ["Nothing goes out before Jan 5."]);
  t.mock.timers.setTime(new Date("2027-01-05T15:00:00Z").getTime());
  assert.deepEqual(sendingOff(on), []);
  assert.deepEqual(sendingOff({ ...on, live_sending: "0", autopilot: "0" }).length, 2);
  process.env = env;
});

test("no dashes on the home page, and nothing on it can approve or send", () => {
  const page = fs.readFileSync("app/(admin)/page.tsx", "utf8"), lib = fs.readFileSync("lib/home.ts", "utf8");
  assert.doesNotMatch(page + lib, /[\u2013\u2014]/);
  assert.doesNotMatch(page, /SampleReview|sendOne|sendApproved|saveSettings|Recommended/);
  assert.doesNotMatch(lib, /\b(?:INSERT|UPDATE|DELETE)\b/);
});
