import { ensurePhotos } from "./places";
import { all, logEvent, run } from "./db";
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
  const strip = (b: Business) => ({ ...b, custom_html: null });
  const withPhotos = await Promise.all(builds.map((b) => ensurePhotos(b)));
  return { shots: shots.map(strip), builds: withPhotos.map(strip) };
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
       status='approved', updated_at=datetime('now') WHERE id=? AND status='queued'`,
    [html, notes, id],
  );
  if (res.rowsAffected) await logEvent(id, "status", "Custom homepage built, ready to send");
}

export async function failBuild(id: number, attempts: number, msg: string) {
  if (attempts >= MAX_BUILD_ATTEMPTS) {
    const res = await run(
      "UPDATE businesses SET build_attempts=?, build_error=?, status='approved', updated_at=datetime('now') WHERE id=? AND status='queued'",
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
