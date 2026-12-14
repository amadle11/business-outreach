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

/**
 * Result of the quality check. A custom design that fails falls back to the standard design
 * (which is checked again on the next run). If the standard design fails too, it's held back for good.
 */
export async function saveQa(id: number, pass: boolean, notes: string) {
  const b = await one<{ custom_html: string | null }>("SELECT custom_html IS NOT NULL AS custom_html FROM businesses WHERE id=?", [id]);
  if (!pass && b?.custom_html) {
    await run(
      "UPDATE businesses SET custom_html=NULL, build_error=?, qa_status=NULL, qa_notes=?, updated_at=datetime('now') WHERE id=?",
      [`Custom design didn't pass the quality check; using the standard design`, notes.slice(0, 1000), id],
    );
    await logEvent(id, "qa", `Quality check failed on the custom design (${notes.slice(0, 200)}). Switched to the standard design.`);
    return;
  }
  await run("UPDATE businesses SET qa_status=?, qa_notes=?, qa_at=datetime('now'), updated_at=datetime('now') WHERE id=?", [
    pass ? "passed" : "failed",
    notes.slice(0, 1000),
    id,
  ]);
  await logEvent(id, "qa", pass ? `Passed the quality check. ${notes.slice(0, 200)}` : `Held back: failed the quality check (${notes.slice(0, 200)})`);
}
