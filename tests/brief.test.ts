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
  const add = async (name: string) => {
    const id = await insertBusiness({ name, profile: "home", email: "hi@oldstucksample.example", status: "approved" });
    await run("UPDATE businesses SET custom_html='<x>' WHERE id=?", [id]);
    return id;
  };

  const id = await add("Old Stuck Sample");
  await run("UPDATE businesses SET qa_status='failed', qa_notes='Score 4/10. Wrong photos', qa_at=datetime('now','-9 days') WHERE id=?", [id]);
  let m = await summaryText([]);
  assert.match(m.subject, /1 stuck/);
  assert.doesNotMatch(m.text, /Nothing today/);
  assert.match(m.text, /Old Stuck Sample: Score 4\/10\. Wrong photos/);
  assert.match(m.html, /Wrong photos/);
  assert.doesNotMatch(JSON.stringify(await report()), /hi@/);

  assert.deepEqual(await requeueHeld(), ["Old Stuck Sample"]);
  assert.match((await summaryText([])).text, /Nothing today/); // building normally again
  await run("UPDATE businesses SET updated_at=datetime('now','-2 days') WHERE id=?", [id]);
  assert.match((await summaryText([])).text, /1 sample is stuck/); // queued for over a day

  // A corrected design is checked again; a pass becomes an approve/skip item.
  await run("UPDATE businesses SET status='approved', custom_html='<old>' WHERE id=?", [id]);
  await saveRevision(id, "<new>", "Score 6/10");
  await saveQa(id, true, "Score 8/10. Good", 8);
  m = await summaryText([]);
  assert.match(m.subject, /1 to approve/);
  assert.match(m.text, /do=approve[\s\S]*do=skip/);
  assert.doesNotMatch(m.text, /STUCK/);
  assert.match(m.text, /Approve all 1 and send: https:\/\/example\.test\/r\/all\?exp=/);
  assert.match(m.html, /Approve all 1 and send/);
});

test("the brief matches the dashboard: ready samples without an email and new leads are never 'nothing today' (Muse, Dec 22)", async () => {
  const { run, all } = await import("../lib/db");
  const { insertBusiness } = await import("../lib/businesses");
  const { summaryText } = await import("../lib/autopilot");
  const { saveEmail, report } = await import("../lib/worker-jobs");
  await run("DELETE FROM businesses");
  for (const name of ["NJ Cleaning", "Bud's Outboard Marine", "NJ Auto Body"]) {
    const id = await insertBusiness({ name, profile: "home", status: "approved" });
    await run("UPDATE businesses SET qa_status='passed', qa_score=9, custom_html='<x>', listed_website='https://www.njcleaning.example' WHERE id=?", [id]);
  }
  for (let i = 0; i < 4; i++) await insertBusiness({ name: `New lead ${i}`, profile: "home", status: "new" });
  const [nj] = await all<{ id: number }>("SELECT id FROM businesses WHERE name='NJ Cleaning'");
  await saveEmail(nj.id, null, "their site has a contact form but no email address (checked 3 pages)");

  let m = await summaryText([]);
  assert.doesNotMatch(m.text, /Nothing today/);
  assert.match(m.text, /3 good samples are left out because of the address/);
  assert.match(m.text, /NJ Cleaning: no email address \(their site has a contact form but no email address/);
  assert.match(m.text, /4 new leads are in Recommended \(0 with an email address\)/);
  assert.match(m.text, /In the app now: 4 recommended, 0 building, 3 ready \(0 to approve, 0 approved, 0 in the quality check, 0 held back, 3 left out for the address\)/);
  assert.match(m.subject, /3 left out, 4 new leads/);

  // Found later: the sample becomes an Approve/Skip item, and the report shows only the domain.
  await saveEmail(nj.id, "Info@NJCleaning.example", "on their website, at their own domain");
  await saveEmail(nj.id, "other@else.example", "on their website"); // never replaces an address
  m = await summaryText([]);
  assert.match(m.subject, /1 to approve/);
  assert.match(m.text, /NJ Cleaning, .*\(to info@njcleaning\.example\)/);
  // An address at an unrelated business's domain keeps the sample out, with the reason.
  const [bud] = await all<{ id: number }>("SELECT id FROM businesses WHERE name=?", ["Bud's Outboard Marine"]);
  await saveEmail(bud.id, "orders@centennialwineandspirits.example", "on their website");
  m = await summaryText([]);
  assert.match(m.text, /Bud's Outboard Marine: centennialwineandspirits\.example looks like another business's address, not Bud's Outboard Marine's/);
  assert.match(m.html, /Left out \(2, not part of Approve all\)/);
  assert.doesNotMatch(m.text, /\(to orders@/);
  const r = JSON.stringify(await report(["nj cleaning"]));
  assert.doesNotMatch(r, /info@/);
  assert.match(r, /"emailDomain":"njcleaning\.example","emailOwner":"own","emailMatchesSite":true/);
  assert.match(r, /"lookup":\[\{[^\]]*"name":"NJ Cleaning"/);
});

test("one address on two leads is not saved twice, and the brief keeps both out", async () => {
  const { run, all } = await import("../lib/db");
  const { insertBusiness } = await import("../lib/businesses");
  const { summaryText } = await import("../lib/autopilot");
  const { saveEmail } = await import("../lib/worker-jobs");
  await run("DELETE FROM businesses");
  const a = await insertBusiness({ name: "Corner Deli", profile: "home", status: "approved" });
  const b = await insertBusiness({ name: "Harbor Diner", profile: "home", status: "approved" });
  await run("UPDATE businesses SET qa_status='passed', qa_score=8, custom_html='<x>'");
  await saveEmail(a, "someone@gmail.com", "on their website");
  await saveEmail(b, "Someone@gmail.com", "on their website");
  const rows = await all<{ email: string | null; email_note: string }>("SELECT email, email_note FROM businesses ORDER BY id");
  assert.deepEqual(rows.map((r) => r.email), ["someone@gmail.com", null]);
  assert.match(rows[1].email_note, /already on another lead \(Corner Deli\)/);
  assert.match((await summaryText([])).text, /to someone@gmail\.com/);
  await run("UPDATE businesses SET email='someone@gmail.com' WHERE id=?", [b]); // saved before this check existed
  const t = (await summaryText([])).text;
  assert.match(t, /Harbor Diner: (Corner Deli has the same address|it's a personal gmail)/);
  assert.match(t, /Corner Deli: Harbor Diner has the same address/);
  assert.doesNotMatch(t, /Approve:/);
});
