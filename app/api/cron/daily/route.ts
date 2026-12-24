import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { checkInbox } from "@/lib/inbox";
import { sendDueFollowups } from "@/lib/send";
import { getSettings } from "@/lib/settings";
import { gmailConfigured } from "@/lib/mail";
import { autoPick, autoSend, briefSentToday, inBriefWindow, isBriefDay, pingReplies, sendBrief } from "@/lib/autopilot";
import { guardBrief } from "@/lib/brief-guard";

export const maxDuration = 26;

/**
 * Background jobs, split so each request stays short:
 *   ?part=tick       hourly from the host's timer: the day's picks, and the brief on Mondays from 7 AM New York time
 *                    (retried every hour until 9 PM if it fails); otherwise replies, sends and follow-ups, and on
 *                    Mondays a check that the brief is still in the Inbox (moved back from Trash if needed)
 *   ?part=inbox      once a day from GitHub, in case the timer missed: replies, picks, and the brief if it's Monday
 *   ?part=replies    check Gmail, ping you right away about new replies, and send what you approved
 *   ?part=send       send what you approved (weekdays 9 AM to 5 PM, a few per call)
 *   ?part=followups  send up to 5 due follow-ups; call again while { more: true }
 *   ?part=resend     send the brief now, with today's numbers (run by hand)
 *   ?part=brief      status for the morning check: is a brief due today, was it sent, any error, is it in the Inbox
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return new NextResponse("Unauthorized", { status: 401 });
  const part = new URL(req.url).searchParams.get("part") || "inbox";
  try {
    if (part === "tick") {
      if (await briefDue()) return brief();
      const { picked } = await autoPick();
      if (!gmailConfigured()) return NextResponse.json({ skipped: "Gmail not configured" });
      // Today's brief went out: make sure it is still in the Inbox (moved back and starred if it was trashed).
      const inInbox = (await briefSentToday()) && inBriefWindow() ? await guardBrief().catch((e) => ({ error: String(e) })) : undefined;
      const result = await checkInbox();
      await pingReplies(result.replyIds);
      const sent = await autoSend().catch((e) => ({ error: String(e) }));
      const followups = await sendDueFollowups(2).catch((e) => ({ error: String(e) }));
      return NextResponse.json({ ...result, picked, sent, followups, brief: inInbox });
    }
    if (part === "inbox") {
      if (await briefDue()) return brief();
      const { picked } = await autoPick();
      if (!gmailConfigured()) return NextResponse.json({ picked, skipped: "Gmail not configured" });
      const result = await checkInbox();
      await pingReplies(result.replyIds);
      return NextResponse.json({ ...result, picked, brief: isBriefDay() ? "already sent today" : "Mondays only" });
    }
    if (part === "resend") {
      if (!gmailConfigured() || !inBriefWindow()) return NextResponse.json({ skipped: "Gmail not configured or outside 7 AM-9 PM" });
      await sendBrief();
      return NextResponse.json({ brief: "sent again" });
    }
    if (part === "brief") {
      const s = await getSettings();
      const sent = await briefSentToday();
      const guard = sent ? await guardBrief().catch((e) => ({ error: String(e) })) : undefined;
      return NextResponse.json({ due: isBriefDay(), sentToday: sent, lastBriefDate: s.last_brief_date || "", lastError: s.last_brief_error || "", guard });
    }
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

/** Mondays, once, in the daytime. */
async function briefDue() {
  return isBriefDay() && inBriefWindow() && gmailConfigured() && !(await briefSentToday());
}
async function brief() {
  const { picked } = await autoPick();
  await sendBrief();
  return NextResponse.json({ picked, brief: "sent" });
}
