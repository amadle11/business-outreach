import { all, logEvent, run } from "./db";
import { isSuppressed, setStatus } from "./businesses";
import { FIRST_SEND, HOLD_REASON, onHold } from "./clock";
import { checkEmail } from "./email-gate";
import { composeEmail, unsubscribeUrl } from "./outreach";
import { DailyLimit, limitReached } from "./limit";
import { gmailConfigured, sendMail } from "./mail";
import { isShown } from "./ready";
import { getSettings, setupProblems, type Settings } from "./settings";
import type { Business } from "./types";

export type SendSummary = {
  emailed: number;
  tests: number;
  skipped: { name: string; reason: string }[];
  errors: { name: string; error: string }[];
  /** The day's limit stopped at least one. */
  limited?: boolean;
};

function addDays(days: number) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

/** Email every approved lead. Email is the only way anyone is contacted (Anthony, Dec 27 2026). In test mode, real businesses are never contacted. */
export async function sendApproved(ids?: number[]): Promise<SendSummary> {
  const s = await getSettings();
  const live = s.live_sending === "1";
  const problems = setupProblems(s);
  let rows = await all<Business>("SELECT * FROM businesses WHERE status = 'approved' ORDER BY id");
  if (ids) rows = rows.filter((r) => ids.includes(r.id));
  const out: SendSummary = { emailed: 0, tests: 0, skipped: [], errors: [] };
  // The day's limit comes first (lib/limit.ts). lib/mail.ts checks it again for every single email.
  let full = live ? await limitReached() : null;

  for (const b of rows) {
    if (await isSuppressed(b)) {
      await setStatus(b.id, "opted_out", "On the do-not-contact list");
      out.skipped.push({ name: b.name, reason: "opted out earlier" });
      continue;
    }
    // Nothing leaves unless the sample passed the quality check.
    if (!b.is_sample && !isShown(b)) {
      out.skipped.push({ name: b.name, reason: b.qa_status === "failed" ? "held back: failed the quality check" : "quality check not done yet" });
      continue;
    }
    // ...and never to an address that isn't clearly theirs.
    const issue = b.is_sample ? (b.email ? null : { reason: "no email address" }) : await checkEmail(b);
    if (issue) {
      out.skipped.push({ name: b.name, reason: issue.reason });
      continue;
    }
    // Last stop for every way of sending: the scheduled run and the Send button both end up here.
    if (!b.is_sample && onHold()) {
      out.skipped.push({ name: b.name, reason: HOLD_REASON });
      continue;
    }
    try {
      if (b.is_sample) {
        await markContacted(b, s, "Practice business: nothing was sent", null);
        out.emailed++;
        continue;
      }
      if (live && problems.length) {
        out.skipped.push({ name: b.name, reason: `email paused: ${problems[0]}` });
        continue;
      }
      if (live && full) {
        out.skipped.push({ name: b.name, reason: full });
        out.limited = true;
        continue;
      }
      const m = composeEmail(b, s);
      if (!live) {
        // Test mode: send the exact email to yourself instead of the business.
        if (gmailConfigured()) {
          await sendMail({
            to: process.env.GMAIL_ADDRESS!,
            subject: `[TEST, would go to ${b.email}] ${m.subject}`,
            text: m.text,
            html: m.html,
            fromName: s.my_name,
          });
        }
        await logEvent(b.id, "test_send", `Test mode: email preview sent to you instead of ${b.email}`);
        out.tests++;
        continue;
      }
      const r = await sendMail({
        to: b.email!,
        subject: m.subject,
        text: m.text,
        html: m.html,
        fromName: s.my_name,
        unsubscribeUrl: unsubscribeUrl(b),
      });
      await markContacted(b, s, `Emailed ${b.email}: "${m.subject}"`, r.messageId);
      out.emailed++;
    } catch (e) {
      if (e instanceof DailyLimit) {
        full = e.message;
        out.skipped.push({ name: b.name, reason: full });
        out.limited = true;
        continue;
      }
      const msg = e instanceof Error ? e.message : String(e);
      await logEvent(b.id, "error", `Send failed: ${msg}`);
      out.errors.push({ name: b.name, error: msg });
    }
  }
  await logEvent(
    null,
    "send_run",
    `${live ? "Live" : "Practice"} send: ${out.emailed} emails, ${out.tests} test sends, ${out.skipped.length} skipped, ${out.errors.length} errors`,
    out,
  );
  return out;
}

async function markContacted(b: Business, s: Settings, detail: string, messageId: string | null) {
  await run(
    `UPDATE businesses SET status='contacted', channel='email', contacted_at=datetime('now'), email_message_id=?,
      follow_up_at=?, updated_at=datetime('now') WHERE id=?`,
    [messageId, addDays(Number(s.followup_days) || 5), b.id],
  );
  await logEvent(b.id, "email_sent", detail);
}

/** Daily: send the one automatic follow-up email to contacted leads who never replied. */
export async function sendDueFollowups(limit = 5): Promise<{ sent: number; more: boolean }> {
  if (onHold()) return { sent: 0, more: false };
  const s = await getSettings();
  if (s.followup_enabled !== "1" || s.live_sending !== "1" || setupProblems(s).length > 0) return { sent: 0, more: false };
  if (await limitReached()) return { sent: 0, more: false };
  const today = new Date().toISOString().slice(0, 10);
  const due = await all<Business>(
    `SELECT * FROM businesses WHERE status='contacted' AND channel='email' AND followups_sent=0
       AND follow_up_at IS NOT NULL AND follow_up_at <= ? AND last_reply_at IS NULL AND contacted_at >= ? LIMIT ?`,
    // Anyone emailed before the launch got an old sample, so no automatic nudge about it.
    [today, FIRST_SEND, limit + 1],
  );
  const more = due.length > limit;
  due.splice(limit);
  let n = 0;
  for (const b of due) {
    if (await isSuppressed(b)) continue;
    try {
      if (!b.is_sample) {
        const m = composeEmail(b, s, "followup");
        await sendMail({
          to: b.email!,
          subject: m.subject,
          text: m.text,
          html: m.html,
          fromName: s.my_name,
          inReplyTo: b.email_message_id,
          unsubscribeUrl: unsubscribeUrl(b),
        });
      }
      await run(
        "UPDATE businesses SET followups_sent=1, follow_up_at=?, updated_at=datetime('now') WHERE id=?",
        [addDays(7), b.id],
      );
      await logEvent(b.id, "followup_sent", b.is_sample ? "Follow-up simulated (sample lead)" : `Follow-up email sent to ${b.email}`);
      n++;
    } catch (e) {
      // Today's places are gone: the rest stay due and go out another day.
      if (e instanceof DailyLimit) return { sent: n, more: false };
      await logEvent(b.id, "error", `Follow-up failed: ${e instanceof Error ? e.message : e}`);
    }
  }
  return { sent: n, more };
}

/** A note to your own Gmail. */
export async function notifySelf(subject: string, text: string, html?: string): Promise<string | undefined> {
  if (!gmailConfigured()) return;
  return (await sendMail({ to: process.env.GMAIL_ADDRESS!, subject, text, html, fromName: "Anthony Builds" })).messageId;
}
