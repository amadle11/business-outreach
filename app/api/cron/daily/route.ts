import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { checkInbox } from "@/lib/inbox";
import { notifySelf, sendDueFollowups } from "@/lib/send";
import { one } from "@/lib/db";
import { appUrl } from "@/lib/settings";
import { gmailConfigured } from "@/lib/mail";
import { autoPick, autoSend, autopilotOn, briefSentToday, dailySummary, nyParts, pingReplies } from "@/lib/autopilot";

export const maxDuration = 26;

/**
 * Daily jobs, split so each request stays short:
 *   ?part=inbox      check Gmail for replies, pick today's autopilot builds, email the morning summary
 *   ?part=replies    hourly: check Gmail, ping you right away about new replies, and send what you approved
 *   ?part=send       send what you approved (weekdays 9 AM to 5 PM, up to 8 per call)
 *   ?part=followups  send up to 5 due follow-ups; call again while { more: true }
 *   ?part=tick       hourly from Netlify: the morning brief once a day from 7 AM New York time (until 9 PM)
 *                    (retried every hour until it goes out), otherwise replies + sends + follow-ups
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return new NextResponse("Unauthorized", { status: 401 });
  const part = new URL(req.url).searchParams.get("part") || "inbox";
  try {
    if (part === "tick") {
      const { hour } = nyParts();
      if (hour >= 7 && hour < 21 && (await autopilotOn()) && !(await briefSentToday())) return morning();
      if (!gmailConfigured()) return NextResponse.json({ skipped: "Gmail not configured" });
      const result = await checkInbox();
      await pingReplies(result.replyIds);
      const sent = await autoSend().catch((e) => ({ error: String(e) }));
      const followups = await sendDueFollowups(2).catch((e) => ({ error: String(e) }));
      return NextResponse.json({ ...result, sent, followups });
    }
    if (part === "inbox") return morning();
    if (part === "replies") {
      if (!gmailConfigured()) return NextResponse.json({ skipped: "Gmail not configured" });
      const result = await checkInbox();
      await pingReplies(result.replyIds);
      const sent = await autoSend().catch((e) => ({ error: String(e) }));
      return NextResponse.json({ ...result, sent });
    }
    if (part === "send") return NextResponse.json(await autoSend());
    return NextResponse.json(await sendDueFollowups(5));
  } catch (e) {
    const x = e as { responseText?: string; response?: string };
    return NextResponse.json({ error: String(e), detail: x?.responseText || x?.response || "", more: false }, { status: 500 });
  }
}

/** Morning: check Gmail, pick today's builds, and send the brief (only once per day). */
async function morning() {
  if (!gmailConfigured()) return NextResponse.json({ skipped: "Gmail not configured" });
  const result = await checkInbox();
  await pingReplies(result.replyIds).catch(() => {});
  if (await autopilotOn()) {
    const { picked } = await autoPick();
    if (await briefSentToday()) return NextResponse.json({ ...result, picked, brief: "already sent today" });
    await dailySummary(picked);
    return NextResponse.json({ ...result, picked, brief: "sent" });
  }
  await dailyDigest().catch(() => {});
  return NextResponse.json(result);
}

/** One short email to you, only on days something needs you (when autopilot is off). */
async function dailyDigest() {
  const c = await one<{ replies: number; calls: number; due: number }>(
    `SELECT (SELECT count(*) FROM businesses WHERE needs_response=1) AS replies,
      (SELECT count(*) FROM businesses WHERE status='to_call' AND (follow_up_at IS NULL OR follow_up_at <= date('now'))) AS calls,
      (SELECT count(*) FROM businesses WHERE follow_up_at IS NOT NULL AND follow_up_at <= date('now') AND status IN ('replied','talking')) AS due`,
  );
  if (!c || c.replies + c.calls + c.due === 0) return;
  const parts = [
    c.replies && `${c.replies} ${c.replies === 1 ? "reply" : "replies"} to answer`,
    c.calls && `${c.calls} to call`,
    c.due && `${c.due} follow-up${c.due === 1 ? "" : "s"} due`,
  ].filter(Boolean);
  await notifySelf(`Today: ${parts.join(", ")}`, `${parts.join("\n")}\n\nOpen your dashboard: ${appUrl()}/`);
}
