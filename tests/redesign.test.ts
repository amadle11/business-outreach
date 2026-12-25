import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inSendWindow, isBriefDay, onHold, whenItSends } from "../lib/clock";
import { learnedRules } from "../lib/redesigns";

process.env.DATABASE_URL = `file:${fs.mkdtempSync(path.join(os.tmpdir(), "redesign-"))}/t.db`;
Object.assign(process.env, { CRON_SECRET: "x", APP_URL: "https://example.test", GMAIL_ADDRESS: "", GMAIL_APP_PASSWORD: "" });
type B = import("../lib/types").Business;

test("nothing is sent before Tuesday January 5, and the brief is Mondays only", async () => {
  assert.equal(onHold(new Date("2026-12-28T15:00:00Z")), true);
  assert.equal(inSendWindow(new Date("2027-01-04T15:00:00Z")), false, "Monday Jan 4, 10 AM");
  assert.equal(onHold(new Date("2027-01-05T04:59:00Z")), true, "still Jan 4 in New York");
  assert.equal(inSendWindow(new Date("2027-01-05T14:05:00Z")), true, "Tuesday Jan 5, 9:05 AM");
  assert.match(whenItSends(new Date("2027-01-04T15:00:00Z")), /Tuesday, January 5/);
  assert.equal(isBriefDay(new Date("2027-01-04T12:30:00Z")), true);
  assert.equal(isBriefDay(new Date("2027-01-05T12:30:00Z")), false);
});

test("the hold stops every way of sending, even the Send button", { skip: !onHold() }, async () => {
  const { run } = await import("../lib/db");
  const { insertBusiness } = await import("../lib/businesses");
  const { sendApproved, sendDueFollowups } = await import("../lib/send");
  await run("INSERT INTO settings (key,value) VALUES ('live_sending','1'),('my_phone','555'),('templates_version','5')");
  const id = await insertBusiness({ name: "Harbor Painting", profile: "home", email: "hi@harborpainting.example", status: "approved" });
  await run("UPDATE businesses SET custom_html='<x>', qa_status='passed', qa_score=9, ok_to_send=1 WHERE id=?", [id]);
  const r = await sendApproved([id]);
  assert.equal(r.emailed, 0);
  assert.match(r.skipped[0].reason, /holiday hold/);
  assert.deepEqual(await sendDueFollowups(), { sent: 0, more: false });
});

test("Redesign: note goes to the builder, old links die, it comes back as a new sample with what changed", async () => {
  const { run, one, all } = await import("../lib/db");
  const { insertBusiness } = await import("../lib/businesses");
  const w = await import("../lib/worker-jobs");
  const { decisionLink, checkDecision } = await import("../lib/sign");
  const { redesignSample, approveSample } = await import("../lib/decide");
  const { summaryText } = await import("../lib/autopilot");
  await run("DELETE FROM businesses");
  const get = async (id: number) => (await one<B>("SELECT * FROM businesses WHERE id=?", [id]))!;
  const id = await insertBusiness({ name: "Corner Diner", profile: "food", email: "hi@cornerdiner.example", status: "queued" });
  await w.saveBuild(id, "<first>", "n", "first brief");
  await w.saveShot(id, "sample_desktop", "D");
  await w.saveShot(id, "sample_mobile", "M");
  await w.saveQa(id, true, "Score 8/10", 8);
  assert.equal((await approveSample(id, "test")).ok, true);

  const link = new URL(decisionLink("https://example.test", await get(id), "redesign"));
  const works = async (act = "redesign") => checkDecision(await get(id), act, Number(link.searchParams.get("exp")), link.searchParams.get("sig")!);
  assert.equal(await works(), true);
  assert.equal(await works("approve"), false, "a redesign link can't approve");

  assert.equal((await redesignSample(id, "  ", "test")).ok, false);
  assert.equal((await get(id)).custom_html, "<first>", "an empty note changes nothing");
  assert.equal((await redesignSample(id, "Photos look like stock.\n Make the menu bigger", "test")).ok, true);
  let b = await get(id);
  assert.deepEqual([b.status, b.custom_html, b.ok_to_send, b.redesign_note], ["queued", null, 0, "Photos look like stock. Make the menu bigger"]);
  assert.equal(await works(), false);
  assert.deepEqual(await w.before(id), { desktop: "D", phone: "M", html: "<first>" });
  assert.equal((await redesignSample(id, "again please", "test")).ok, false, "already being rebuilt");
  assert.match((await summaryText()).text, /Being redesigned from your notes: Corner Diner/);

  // A rebuild that doesn't follow the note is thrown out and keeps the note for the next try.
  await w.saveBuild(id, "<second>", "n", "second brief");
  await w.saveQa(id, false, "Fail: the redesign doesn't clearly follow the note", 8);
  b = await get(id);
  assert.deepEqual([b.status, b.redesign_note], ["queued", "Photos look like stock. Make the menu bigger"]);
  await w.saveBuild(id, "<third>", "n", "third brief");
  await w.saveQa(id, true, "Score 9/10", 9, null, "Real photos of the diner, and the menu fills the first screen.");
  b = await get(id);
  assert.deepEqual([b.qa_status, b.redesign_note, b.ok_to_send], ["passed", null, 0], "needs a new yes");
  const m = await summaryText();
  assert.match(m.text, /You asked: Photos look like stock\. Make the menu bigger[\s\S]*What changed: Real photos of the diner[\s\S]*Approve: [\s\S]*Redesign: [\s\S]*Skip: /);
  assert.equal((await all("SELECT 1 FROM shots WHERE kind LIKE 'before_%'")).length, 0);
});

test("a theme becomes a design rule once two different businesses were sent back for it", () => {
  const n = (business_id: number, note: string) => ({ business_id, note });
  assert.deepEqual(learnedRules([n(1, "photos are blurry"), n(1, "photos still bad")]), []);
  const r = learnedRules([n(1, "photos are blurry"), n(2, "these pictures look like stock")]);
  assert.equal(r.length, 1);
  assert.match(r[0], /Photos are where samples get sent back[\s\S]*Sent back 2 times[\s\S]*blurry/);
});

test("opening a brief link never changes anything by itself; only its button does", () => {
  const page = fs.readFileSync("app/r/page.tsx", "utf8");
  const render = page.slice(page.indexOf("export default async function"));
  assert.doesNotMatch(render, /approveSample|skipSample|redesignSample|approveAll\(/);
});
