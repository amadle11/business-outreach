import { all, logEvent } from "./db";
import { isExcluded } from "./exclude";
import { emailOwners, setStatus } from "./businesses";
import { inSendWindow, isWeekday, nyDate, nyParts, onHold } from "./clock";
import { checkEmail } from "./email-gate";
import { LEAN, readySplit } from "./ready";
import { notifySelf, sendApproved, type SendSummary } from "./send";
import { appUrl, getSettings, setSetting } from "./settings";
import { BATCH, MAX_WEEK, weekBatch } from "./batch";
import { leadTrack, TRACKS } from "./tracks";
import type { Business } from "./types";

// The only flow (Anthony, Dec 27 2026):
//   1. each week about 5 leads with an email address become a finished batch, Systems and Automations first
//   2. Monday, Muse brings Anthony the batch in chat: a name and a live link for each
//   3. he answers approve, redesign or skip for each one, and Muse taps his answers on each lead's page
//   4. approved ones are emailed on weekdays 9 to 5, one follow up goes out by itself, and replies come back here
// Picking and sending by itself need Autopilot, emailing a business needs Live. Both are off until Anthony turns them on,
// and nothing at all goes out before Jan 5, 2027 (lib/clock.ts).

/** Pick the week's batch, or the replacements it still needs. `now` is the run started by hand, which skips the timer's rules. */
export async function autoPick(now = false): Promise<{ picked: string[] }> {
  const s = await getSettings();
  // Once a day is enough, and this runs hourly.
  if (!now && (s.autopilot !== "1" || !isWeekday() || nyParts().hour < 5 || s.last_pick_date === nyDate())) return { picked: [] };
  await setSetting("last_pick_date", nyDate());
  const w = await weekBatch();
  // Held-back samples get a replacement, up to MAX_WEEK, so a bad week can't run up the bill.
  const n = Math.min(BATCH - (w.picked - w.held), MAX_WEEK - w.picked);
  if (n <= 0) return { picked: [] };
  const pool = await all<Business>(
    `SELECT ${LEAN} FROM businesses WHERE status='new' AND is_sample=0 AND email IS NOT NULL
       ORDER BY coalesce(site_score,0) DESC, coalesce(rating,0) * coalesce(review_count,0) DESC, id`,
  );
  // Email is the only way in, so an address that can't be used takes a lead out.
  const good: Business[] = [];
  const taken = await emailOwners();
  for (const b of pool) if (!isExcluded(b) && !(await checkEmail(b, taken))) good.push(b);
  // The week's mix first, then whatever is left, Systems and Automations before websites.
  const rows: Business[] = [];
  const inBatch = (k: string) => w.tracks.filter((t) => t === k).length + rows.filter((b) => leadTrack(b).key === k).length;
  for (const full of [false, true])
    for (const t of TRACKS)
      for (const b of good) if (rows.length < n && leadTrack(b).key === t.key && !rows.includes(b) && (full || inBatch(t.key) < t.batch)) rows.push(b);
  for (const b of rows) {
    const site = leadTrack(b).key === "sites";
    await setStatus(b.id, site ? "queued" : "approved", site ? "In this week's batch, website sample to be built" : `In this week's batch with the ${leadTrack(b).name} demo`);
    await logEvent(b.id, "autopilot_pick", `Picked for the week (emails ${b.email} once you approve)`);
  }
  return { picked: rows.map((b) => b.name) };
}

/** Send what you approved, a few per call. Weekdays 9 AM to 5 PM New York time only, and never during the holiday hold. lib/limit.ts caps the day. */
const PER_RUN = 4;
export async function autoSend(): Promise<(SendSummary & { more: boolean }) | { skipped: string; more: false }> {
  const s = await getSettings();
  if (s.autopilot !== "1") return { skipped: "autopilot off", more: false };
  if (!inSendWindow()) return { skipped: onHold() ? "holiday hold until January 5" : "outside weekday 9-5", more: false };
  const due = (await readySplit()).go.filter((b) => b.ok_to_send);
  if (!due.length) return { skipped: "nothing approved", more: false };
  const r = await sendApproved(due.slice(0, PER_RUN).map((b) => b.id));
  return { ...r, more: due.length > PER_RUN && r.errors.length === 0 && !r.limited };
}

/** Sent to you right away when the Gmail check finds a reply. */
export async function pingReplies(ids: number[]) {
  if (!ids.length) return;
  const rows = await all<Business>(`SELECT * FROM businesses WHERE id IN (${ids.map(() => "?").join(",")})`, ids);
  await notifySelf(
    rows.length === 1 ? `${rows[0].name} replied` : `${rows.length} businesses replied`,
    "Answer them in Gmail, like a normal email. The app notices when you've answered.\n\n" +
      rows.map((b) => `${b.name} wrote:\n"${b.last_reply_snippet ?? ""}"\n${appUrl()}/leads/${b.id}`).join("\n\n"),
  );
}
