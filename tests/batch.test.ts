import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { weekStart } from "../lib/batch";

process.env.DATABASE_URL = `file:${fs.mkdtempSync(path.join(os.tmpdir(), "batch-"))}/t.db`;
Object.assign(process.env, { CRON_SECRET: "x", APP_URL: "https://example.test", GMAIL_ADDRESS: "", GMAIL_APP_PASSWORD: "" });

test("a week starts on Monday, New York time", () => {
  assert.equal(weekStart(new Date("2027-01-04T15:00:00Z")), "2027-01-04");
  assert.equal(weekStart(new Date("2027-01-11T04:30:00Z")), "2027-01-04", "still Sunday night in New York");
  assert.equal(weekStart(new Date("2027-01-08T15:00:00Z")), "2027-01-04");
});

test("5 samples a week; one that keeps failing is replaced and never shown; then the batch is ready", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-04T15:00:00Z") });
  const { run, all } = await import("../lib/db");
  const { insertBusiness } = await import("../lib/businesses");
  const { autoPick } = await import("../lib/autopilot");
  const { weekBatch } = await import("../lib/batch");
  const { saveBuild, saveQa } = await import("../lib/worker-jobs");
  const { readySplit } = await import("../lib/ready");
  const { trackCounts } = await import("../lib/flow");
  await run("INSERT INTO settings (key,value) VALUES ('autopilot','1')");
  for (let i = 0; i < 12; i++) await insertBusiness({ name: `Lead ${i}`, profile: "home", email: `hi@lead${i}.example`, listed_website: `https://lead${i}.example`, status: "new" });
  // Events are stamped by the database's own clock, so put them in the pretend week.
  const pick = async () => {
    const r = await autoPick();
    await run("UPDATE events SET created_at='2027-01-04 15:00:00' WHERE created_at < '2027-01-04'");
    return r.picked.length;
  };
  assert.equal(await pick(), 5);
  assert.equal(await pick(), 0, "once a day");
  t.mock.timers.setTime(new Date("2027-01-05T15:00:00Z").getTime());
  assert.equal(await pick(), 0, "not five more the next day");

  const ids = (await all<{ id: number }>("SELECT id FROM businesses WHERE status='queued'")).map((r) => r.id);
  for (const id of ids.slice(0, 4)) (await saveBuild(id, "<x>", "n"), await saveQa(id, true, "Good", 8));
  await run("UPDATE businesses SET build_attempts=9 WHERE id=?", [ids[4]]);
  await saveBuild(ids[4], "<bad>", "n");
  assert.equal((await weekBatch()).ready, false, "one still in the check");
  await saveQa(ids[4], false, "Score 6/10", 6);

  // Under the floor: nothing Anthony can approve, and not counted as ready.
  const p = await readySplit();
  assert.deepEqual(p.go.map((b) => b.id), ids.slice(0, 4));
  assert.equal(p.out.length, 0);
  assert.equal((await trackCounts()).sites.ready, 4);
  assert.equal((await weekBatch()).ready, false, "a replacement is still to come");

  t.mock.timers.setTime(new Date("2027-01-06T15:00:00Z").getTime());
  assert.equal(await pick(), 1, "one replacement");
  const [r] = await all<{ id: number }>("SELECT id FROM businesses WHERE status='queued'");
  await saveBuild(r.id, "<x>", "n");
  await saveQa(r.id, true, "Good", 9);
  const w = await weekBatch();
  assert.deepEqual([w.ready, w.passed.length, w.held, w.picked], [true, 5, 1, 6]);
});

test("the week leans on Systems and Automations, skips anyone without an address, and only websites cost a build", async () => {
  const { run, all } = await import("../lib/db");
  const { insertBusiness } = await import("../lib/businesses");
  const { autoPick } = await import("../lib/autopilot");
  const { pendingJobs } = await import("../lib/worker-jobs");
  await run("DELETE FROM businesses"); await run("DELETE FROM events");
  const add = (name: string, tracks: string, email = true) => insertBusiness({ name, profile: "home", tracks, lead_type: tracks === "sites" ? "outdated" : "has_site", listed_website: `https://${name.toLowerCase()}.example`, email: email ? `hi@${name.toLowerCase()}.example` : null });
  for (const [n, t, e] of [["Sa", "systems,automations", 1], ["Sb", "systems", 1], ["Sc", "systems", 1], ["Aa", "automations", 1], ["Ab", "automations,systems", 0], ["Wa", "sites", 1], ["Wb", "sites", 1]] as const) await add(n, t, !!e);
  // Started by hand, so Autopilot being off doesn't matter.
  await run("UPDATE settings SET value='0' WHERE key='autopilot'");
  assert.deepEqual((await autoPick()).picked, []);
  assert.deepEqual((await autoPick(true)).picked.sort(), ["Aa", "Sa", "Sb", "Sc", "Wa"]);
  const st = Object.fromEntries((await all<{ name: string; status: string }>("SELECT name, status FROM businesses")).map((r) => [r.name, r.status]));
  assert.deepEqual([st.Sa, st.Aa, st.Wa, st.Wb, st.Ab], ["approved", "approved", "queued", "new", "new"]);
  assert.deepEqual((await pendingJobs(null, 9)).builds.map((b) => b.name), ["Wa"]);
});
