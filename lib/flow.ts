import { onHold } from "./clock";
import { all } from "./db";
import { fmtDate } from "./format";
import { SHOWN } from "./ready";
import { parseTracks, TRACKS, type TrackKey } from "./tracks";
import type { Settings } from "./settings";
import type { Business } from "./types";

/** Where one emailed business stands with its follow up, in plain words. */
export function followUpState(b: Pick<Business, "last_reply_at" | "followups_sent" | "follow_up_at" | "contacted_at">, s: Settings, firstSend: string): string {
  if (b.last_reply_at) return `Replied ${fmtDate(b.last_reply_at)}`;
  if (b.followups_sent) return "Followed up once. Nothing more goes out";
  if (s.followup_enabled !== "1" || !b.follow_up_at) return "No follow up planned";
  if ((b.contacted_at ?? "") < firstSend) return "No automatic follow up, it was sent before the relaunch";
  if (s.live_sending !== "1") return "Follow up waits while practice mode is on";
  return `Follow up goes out by itself ${fmtDate(b.follow_up_at)}`;
}

/** What happens next to an approved one. */
export function approvedState(s: Settings): string {
  if (s.live_sending !== "1") return "Approved. Waiting, because practice mode is on";
  if (s.autopilot !== "1") return "Approved. Waiting, because Autopilot is off";
  return onHold() ? "Approved. Goes out from January 5" : "Approved. Goes out on the next weekday";
}

export type TrackCount = { leads: number; parked: number; ready: number; sent: number; replies: number };
/** Simple numbers per track. A lead that fits two tracks counts in both. */
export async function trackCounts(): Promise<Record<TrackKey, TrackCount>> {
  const rows = await all<{ tracks: string; status: string; email: number; shown: number; replied: number; n: number }>(
    `SELECT tracks, status, email IS NOT NULL AS email, ${SHOWN} AS shown, last_reply_at IS NOT NULL AS replied, count(*) AS n
       FROM businesses WHERE is_sample=0 AND status IN ('new','queued','approved','contacted','replied','talking','won','lost') GROUP BY 1, 2, 3, 4, 5`,
  );
  const out = Object.fromEntries(TRACKS.map((t) => [t.key, { leads: 0, parked: 0, ready: 0, sent: 0, replies: 0 }])) as Record<TrackKey, TrackCount>;
  for (const r of rows)
    for (const k of parseTracks(r.tracks)) {
      const c = out[k], n = Number(r.n);
      if (r.status === "new" && !r.email) c.parked += n;
      else c.leads += n;
      // An emailable one Anthony can look at, for the track it leads with only.
      if (r.status === "approved" && r.email && r.shown && parseTracks(r.tracks)[0] === k) c.ready += n;
      if (["contacted", "replied", "talking", "won", "lost"].includes(r.status)) c.sent += n;
      if (r.replied) c.replies += n;
    }
  return out;
}
