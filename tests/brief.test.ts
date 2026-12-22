import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("the brief never says nothing today while samples are stuck", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brief-"));
  Object.assign(process.env, { DATABASE_URL: `file:${dir}/t.db`, CRON_SECRET: "x", APP_URL: "https://example.test", GMAIL_ADDRESS: "me@example.test", GMAIL_APP_PASSWORD: "x" });
  const { run } = await import("../lib/db");
  const { insertBusiness } = await import("../lib/businesses");
  const { summaryText } = await import("../lib/autopilot");
  const { requeueHeld, saveQa, saveRevision, report } = await import("../lib/worker-jobs");
  await run("INSERT INTO settings (key,value) VALUES ('live_sending','1'),('my_phone','555'),('templates_version','5')");
  const add = (name: string) => insertBusiness({ name, profile: "home", email: "a@b.co", status: "approved" });

  const id = await add("Old Stuck Sample");
  await run("UPDATE businesses SET qa_status='failed', qa_notes='Score 4/10. Wrong photos', qa_at=datetime('now','-9 days') WHERE id=?", [id]);
  let m = await summaryText([]);
  assert.match(m.subject, /1 stuck/);
  assert.doesNotMatch(m.text, /Nothing today/);
  assert.match(m.text, /Old Stuck Sample: Score 4\/10\. Wrong photos/);
  assert.match(m.html, /Wrong photos/);
  assert.doesNotMatch(JSON.stringify(await report()), /a@b\.co/);

  assert.deepEqual(await requeueHeld(), ["Old Stuck Sample"]);
  assert.match((await summaryText([])).text, /Nothing today/); // building normally again
  await run("UPDATE businesses SET updated_at=datetime('now','-2 days') WHERE id=?", [id]);
  assert.match((await summaryText([])).text, /1 sample is stuck/); // queued for over a day

  // A corrected design is checked again; a pass becomes an approve/skip item.
  await run("UPDATE businesses SET status='approved', custom_html='<old>' WHERE id=?", [id]);
  await saveRevision(id, "<new>", "Score 6/10");
  await saveQa(id, true, "Score 8/10. Good");
  m = await summaryText([]);
  assert.match(m.subject, /1 to approve/);
  assert.match(m.text, /do=approve[\s\S]*do=skip/);
  assert.doesNotMatch(m.text, /STUCK/);
});
