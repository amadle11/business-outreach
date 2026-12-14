import { all, logEvent, one } from "./db";
import { setStatus } from "./businesses";
import { notifySelf, sendApproved, type SendSummary } from "./send";
import { appUrl, getSettings, setupProblems } from "./settings";
import { previewUrl } from "./template";
import type { Business } from "./types";

// Autopilot runs outreach for you:
//   ~7:45 AM Eastern  pick today's best new leads (their homepages get built during the day)
//                     and email you the daily summary
//   ~9:15 AM weekdays send everything built before today (email if we have one, otherwise your call list)
//   hourly            check Gmail and ping you the moment a business replies

function nyDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(d);
}
export function isWeekday(d = new Date()) {
  return !["Sat", "Sun"].includes(nyDay(d));
}

export async function autopilotOn() {
  return (await getSettings()).autopilot === "1";
}

/** Queue today's builds: leads with an email address first, then the best-reviewed. */
export async function autoPick(): Promise<{ picked: string[] }> {
  const s = await getSettings();
  if (s.autopilot !== "1" || !isWeekday()) return { picked: [] };
  const want = Math.max(0, Math.min(25, Number(s.daily_builds) || 5));
  const already = (await one<{ n: number }>(
    "SELECT count(*) AS n FROM events WHERE type='autopilot_pick' AND date(created_at)=date('now')",
  ))?.n ?? 0;
  const n = want - Number(already);
  if (n <= 0) return { picked: [] };
  const rows = await all<Business>(
    `SELECT * FROM businesses WHERE status='new' AND is_sample=0
       ORDER BY (email IS NOT NULL) DESC, coalesce(site_score,0) DESC,
                coalesce(rating,0) * coalesce(review_count,0) DESC, id
       LIMIT ?`,
    [n],
  );
  for (const b of rows) {
    await setStatus(b.id, "queued", "Autopilot picked this one; homepage queued to be built");
    await logEvent(b.id, "autopilot_pick", `Picked by autopilot${b.email ? " (has an email address)" : " (call only)"}`);
  }
  return { picked: rows.map((b) => b.name) };
}

/** Ready to go out this morning: built before today, so you saw them in the summary first. */
async function dueToSend() {
  return all<Business>(
    `SELECT * FROM businesses WHERE status='approved' AND is_sample=0
       AND (custom_built_at IS NULL OR date(custom_built_at) < date('now')) ORDER BY id`,
  );
}

export async function autoSend(): Promise<(SendSummary & { more: boolean }) | { skipped: string; more: false }> {
  const s = await getSettings();
  if (s.autopilot !== "1") return { skipped: "autopilot off", more: false };
  if (!isWeekday()) return { skipped: "weekend", more: false };
  const due = await dueToSend();
  if (!due.length) return { skipped: "nothing ready", more: false };
  const r = await sendApproved(due.slice(0, 8).map((b) => b.id));
  return { ...r, more: due.length > 8 && r.errors.length === 0 };
}

const line = (b: Business, url: string) =>
  `- ${b.name} (${b.category ?? "business"}, ${b.city ?? ""})${b.phone ? `  ${b.phone}` : ""}\n  ${url}`;

/** The morning email. With autopilot on it always comes, so you know it ran. */
export async function dailySummary(picked: string[]) {
  const m = await summaryText(picked);
  await notifySelf(m.subject, m.body);
}

export async function summaryText(picked: string[]) {
  const s = await getSettings();
  const live = s.live_sending === "1";
  const app = appUrl();
  const replies = await all<Business>("SELECT * FROM businesses WHERE needs_response=1 ORDER BY last_reply_at DESC");
  const due = isWeekday() ? await dueToSend() : [];
  const sentYesterday = await all<Business & { kind: string }>(
    `SELECT b.*, e.type AS kind FROM events e JOIN businesses b ON b.id=e.business_id
       WHERE e.type IN ('email_sent','followup_sent','test_send') AND date(e.created_at)=date('now','-1 day')`,
  );
  const calls = await all<Business>(
    "SELECT * FROM businesses WHERE status='to_call' AND (follow_up_at IS NULL OR follow_up_at <= date('now')) ORDER BY updated_at LIMIT 15",
  );
  const building = (await one<{ n: number }>("SELECT count(*) AS n FROM businesses WHERE status='queued'"))?.n ?? 0;
  const pool = (await one<{ n: number }>("SELECT count(*) AS n FROM businesses WHERE status='new' AND is_sample=0"))?.n ?? 0;

  const parts: string[] = [];
  if (replies.length)
    parts.push(
      `REPLIES TO ANSWER (${replies.length})\n` +
        replies.map((b) => `- ${b.name}: "${(b.last_reply_snippet ?? "").slice(0, 140)}"\n  ${app}/leads/${b.id}`).join("\n"),
    );
  if (due.length) {
    const withEmail = due.filter((b) => b.email && s.outreach_mode !== "call_all");
    const head = live
      ? `GOING OUT AT ABOUT 9:15 AM (${due.length}). To hold one, open it and press Not a fit before then.`
      : `READY (${due.length}). Practice mode is on, so at 9:15 AM you get a test copy of each email instead of the business.`;
    parts.push(
      `${head}\n` +
        due.map((b) => line(b, previewUrl(b)) + (withEmail.includes(b) ? `\n  emails ${b.email}` : "\n  no email: goes on your call list")).join("\n"),
    );
  }
  if (calls.length)
    parts.push(`TO CALL (${calls.length})\n` + calls.map((b) => line(b, `${app}/leads/${b.id}`)).join("\n"));
  if (sentYesterday.length)
    parts.push(
      `SENT YESTERDAY (${sentYesterday.length})\n` +
        sentYesterday.map((b) => `- ${b.name}${b.kind === "followup_sent" ? " (follow-up)" : b.kind === "test_send" ? " (test copy to you)" : ""}`).join("\n"),
    );
  parts.push(
    [
      picked.length ? `Building today: ${picked.join(", ")}.` : building ? `${building} homepages still building.` : "",
      `${pool} new leads waiting in the pool.`,
      live ? "" : "Practice mode: no business has been contacted.",
      live && setupProblems(s).email.length ? `Email is paused: ${setupProblems(s).email[0]}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  );

  const subjectBits = [
    replies.length && `${replies.length} ${replies.length === 1 ? "reply" : "replies"}`,
    due.length && `${due.length} ready to send`,
    calls.length && `${calls.length} to call`,
  ].filter(Boolean);
  return {
    subject: `Outreach today: ${subjectBits.length ? subjectBits.join(", ") : "nothing needs you"}`,
    body: parts.join("\n\n") + `\n\nDashboard: ${app}/`,
  };
}

/** Sent right away when the hourly Gmail check finds a reply. */
export async function pingReplies(ids: number[]) {
  if (!ids.length) return;
  const rows = await all<Business>(`SELECT * FROM businesses WHERE id IN (${ids.map(() => "?").join(",")})`, ids);
  const app = appUrl();
  const first = rows[0];
  await notifySelf(
    rows.length === 1 ? `${first.name} replied` : `${rows.length} businesses replied`,
    rows
      .map((b) => `${b.name}${b.phone ? ` (${b.phone})` : ""} wrote:\n"${b.last_reply_snippet ?? ""}"\n${app}/leads/${b.id}`)
      .join("\n\n") + "\n\nAnswer them from Gmail and the app will mark it handled.",
  );
}
