import { ensurePhotos } from "./places";
import { all, logEvent, one, run } from "./db";
import type { Business } from "./types";

// Database side of the GitHub worker. The worker calls these through /api/worker so it only needs CRON_SECRET.

export const MAX_BUILD_ATTEMPTS = 3;

export async function pendingJobs(onlyId: number | null, buildLimit: number) {
  const only = onlyId ? "AND id=" + Number(onlyId) : "";
  const shots = await all<Business>(
    `SELECT * FROM businesses b WHERE lead_type='outdated' AND listed_website IS NOT NULL
       AND status IN ('new','queued','approved') ${only}
       AND NOT EXISTS (SELECT 1 FROM shots s WHERE s.business_id=b.id) ORDER BY id LIMIT 25`,
  );
  const builds = await all<Business>(
    `SELECT * FROM businesses WHERE status='queued' ${only} ORDER BY updated_at, id LIMIT ?`,
    [buildLimit],
  );
  // Built samples that haven't been through the quality check yet.
  const qa = await all<Business>(
    `SELECT * FROM businesses WHERE status='approved' AND qa_status IS NULL AND is_sample=0 ${only} ORDER BY id LIMIT 10`,
  );
  const strip = (b: Business) => ({ ...b, custom_html: null });
  const withPhotos = await Promise.all(builds.map((b) => ensurePhotos(b)));
  return { shots: shots.map(strip), builds: withPhotos.map(strip), qa: qa.map(strip) };
}

export async function saveShot(id: number, kind: string, data: string) {
  await run(
    "INSERT INTO shots (business_id, kind, data) VALUES (?,?,?) ON CONFLICT(business_id, kind) DO UPDATE SET data=excluded.data, created_at=datetime('now')",
    [id, kind, data],
  );
}

export async function saveBuild(id: number, html: string, notes: string) {
  const res = await run(
    `UPDATE businesses SET custom_html=?, custom_built_at=datetime('now'), build_notes=?, build_error=NULL,
       qa_status=NULL, qa_notes=NULL, ok_to_send=0, status='approved', updated_at=datetime('now') WHERE id=? AND status='queued'`,
    [html, notes, id],
  );
  if (res.rowsAffected) await logEvent(id, "status", "Custom homepage built, ready to send");
}

export async function failBuild(id: number, attempts: number, msg: string) {
  if (attempts >= MAX_BUILD_ATTEMPTS) {
    const res = await run(
      "UPDATE businesses SET build_attempts=?, build_error=?, custom_built_at=datetime('now'), qa_status=NULL, ok_to_send=0, status='approved', updated_at=datetime('now') WHERE id=? AND status='queued'",
      [attempts, `Gave up after ${attempts} tries (${msg}); using the basic site`, id],
    );
    if (res.rowsAffected) await logEvent(id, "status", "Custom build failed; using the basic template site");
  } else {
    await run("UPDATE businesses SET build_attempts=?, build_error=?, updated_at=datetime('now') WHERE id=?", [
      attempts,
      msg.slice(0, 300),
      id,
    ]);
  }
}

/** A failed custom design, corrected from the checker's notes. It gets checked again before anything else happens. */
export async function saveRevision(id: number, html: string, notes: string) {
  const res = await run(
    "UPDATE businesses SET custom_html=?, custom_built_at=datetime('now'), qa_status=NULL, qa_notes=?, ok_to_send=0, updated_at=datetime('now') WHERE id=? AND status='approved' AND custom_html IS NOT NULL",
    [html, notes.slice(0, 2000), id],
  );
  if (res.rowsAffected) await logEvent(id, "qa", `Didn't pass, fixed and checked again: ${notes.slice(0, 1500)}`);
}

/** Put every held-back sample back in line for a new build (after the builder or the check was fixed). */
export async function requeueHeld() {
  const rows = await all<{ id: number; name: string }>(
    "SELECT id, name FROM businesses WHERE status='approved' AND qa_status='failed' AND is_sample=0 AND email IS NOT NULL",
  );
  for (const b of rows) {
    await run(
      "UPDATE businesses SET status='queued', qa_status=NULL, build_attempts=0, build_error=NULL, updated_at=datetime('now') WHERE id=? AND status='approved'",
      [b.id],
    );
    await logEvent(b.id, "status", "Held-back sample queued to be built again");
  }
  return rows.map((b) => b.name);
}

/** Where every lead stands and why samples were held back. No contact details: this gets printed in GitHub's logs. */
export async function report() {
  return {
    byStatus: await all("SELECT status, count(*) AS n, sum(email IS NOT NULL) AS withEmail FROM businesses WHERE is_sample=0 GROUP BY status ORDER BY n DESC"),
    batches: await all(
      `SELECT b.id, b.created_at, b.summary, sum(x.status='new') AS ready, sum(x.status!='modern_site' AND x.status!='checking') AS kept,
         sum(x.status!='modern_site' AND x.status!='checking' AND x.email IS NOT NULL) AS keptWithEmail
       FROM batches b LEFT JOIN businesses x ON x.batch_id=b.id GROUP BY b.id ORDER BY b.id DESC LIMIT 6`,
    ),
    samples: await all(
      `SELECT id, name, slug, category, profile, city, status, email IS NOT NULL AS hasEmail, custom_html IS NOT NULL AS custom, qa_status, qa_notes, qa_at, ok_to_send, build_error
       FROM businesses WHERE is_sample=0 AND (status IN ('queued','approved') OR custom_built_at IS NOT NULL) ORDER BY id`,
    ),
    newLeads: await all(
      "SELECT id, name, category, city, site_score, email IS NOT NULL AS hasEmail, batch_id FROM businesses WHERE is_sample=0 AND status='new' ORDER BY email IS NULL, site_score DESC LIMIT 60",
    ),
    checks: await all(
      "SELECT e.business_id, b.name, e.created_at, e.detail FROM events e JOIN businesses b ON b.id=e.business_id WHERE e.type='qa' ORDER BY e.id DESC LIMIT 40",
    ),
    settings: await all("SELECT key, value FROM settings WHERE key IN ('autopilot','live_sending','daily_builds','lead_types','weekly_lead_cap','outreach_mode','last_brief_date','last_weekly_done')"),
  };
}

/**
 * Result of the quality check. A custom design that fails falls back to the standard design
 * (which is checked again on the next run). If the standard design fails too, it's held back for good.
 */
export async function saveQa(id: number, pass: boolean, notes: string) {
  const b = await one<{ custom_html: string | null }>("SELECT custom_html IS NOT NULL AS custom_html FROM businesses WHERE id=?", [id]);
  if (!pass && b?.custom_html) {
    await run(
      "UPDATE businesses SET custom_html=NULL, build_error=?, qa_status=NULL, qa_notes=?, updated_at=datetime('now') WHERE id=?",
      [`Custom design didn't pass the quality check; using the standard design`, notes.slice(0, 2000), id],
    );
    await logEvent(id, "qa", `Quality check failed on the custom design (${notes.slice(0, 1500)}). Switched to the standard design.`);
    return;
  }
  await run("UPDATE businesses SET qa_status=?, qa_notes=?, qa_at=datetime('now'), updated_at=datetime('now') WHERE id=?", [
    pass ? "passed" : "failed",
    notes.slice(0, 2000),
    id,
  ]);
  await logEvent(id, "qa", pass ? `Passed the quality check. ${notes.slice(0, 1500)}` : `Held back: failed the quality check (${notes.slice(0, 1500)})`);
}
