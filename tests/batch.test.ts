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
  const { approveAllProps, shownCounts } = await import("../lib/ready");
  await run("INSERT INTO settings (key,value) VALUES ('autopilot','1'),('daily_builds','20')");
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

  // Under the floor: not in Ready, not in the list of samples left out, counted as still building.
  const p = await approveAllProps(false);
  assert.equal(p.go.length, 4);
  assert.doesNotMatch(JSON.stringify(p), new RegExp(`"id":${ids[4]}\\b|6/10`));
  assert.deepEqual([(await shownCounts()).get("approved"), (await shownCounts()).get("queued")], [4, 1]);
  assert.equal((await weekBatch()).ready, false, "a replacement is still to come");

  t.mock.timers.setTime(new Date("2027-01-06T15:00:00Z").getTime());
  assert.equal(await pick(), 1, "one replacement");
  const [r] = await all<{ id: number }>("SELECT id FROM businesses WHERE status='queued'");
  await saveBuild(r.id, "<x>", "n");
  await saveQa(r.id, true, "Good", 9);
  const w = await weekBatch();
  assert.deepEqual([w.ready, w.passed.length, w.held, w.picked], [true, 5, 1, 6]);
});

test("no brief email goes out by itself", () => {
  const src = fs.readFileSync("app/api/cron/daily/route.ts", "utf8");
  assert.equal(src.match(/sendBrief\(\)/g)?.length, 1);
  assert.match(src, /part === "resend"[\s\S]*await sendBrief\(\)/);
});
