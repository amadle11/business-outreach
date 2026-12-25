import { nyParts } from "./clock";
import { all, one } from "./db";
import { isShown } from "./ready";
import type { Business } from "./types";

/** Anthony, Dec 24 2026: 5 samples a week, built as one batch. */
export const BATCH = 5;
/** The most leads built in one week, counting replacements for samples that kept failing the quality check. */
export const MAX_WEEK = 8;

/** Monday of this week in New York, as YYYY-MM-DD. */
export function weekStart(d = new Date()) {
  const back = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(nyParts(d).day);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(d.getTime() - back * 864e5));
}

/** Where this week's batch stands. `ready` once five passed, or no more will be built this week and at least one passed. */
export async function weekBatch() {
  const week = weekStart();
  const rows = await all<Business>(
    `SELECT id, is_sample, name, status, qa_status, qa_score, CASE WHEN custom_html IS NULL THEN NULL ELSE '1' END AS custom_html FROM businesses
      WHERE id IN (SELECT business_id FROM events WHERE type='autopilot_pick' AND created_at >= ?) ORDER BY id`,
    [week],
  );
  const held = rows.filter((b) => b.status === "approved" && b.qa_status === "failed");
  const working = rows.filter((b) => b.status === "queued" || (b.status === "approved" && !b.qa_status));
  const passed = rows.filter((b) => b.status !== "queued" && b.status !== "new" && !held.includes(b) && !working.includes(b) && (b.status !== "approved" || isShown(b)));
  const more = await one("SELECT 1 FROM businesses WHERE status='new' AND is_sample=0 AND email IS NOT NULL LIMIT 1");
  const done = !working.length && (passed.length >= BATCH || rows.length >= MAX_WEEK || !more);
  return { week, size: BATCH, picked: rows.length, passed: passed.map((b) => b.name), working: working.length, held: held.length, ready: done && passed.length > 0 };
}
