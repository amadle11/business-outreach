import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { checkInbox } from "@/lib/inbox";
import { sendDueFollowups } from "@/lib/send";
import { getSettings } from "@/lib/settings";
import { gmailConfigured } from "@/lib/mail";
import { autoPick, autoSend, briefSentToday, inBriefWindow, pingReplies, sendBrief } from "@/lib/autopilot";
import { guardBrief } from "@/lib/brief-guard";

export const maxDuration = 26;

/**
 * Background jobs, split so each request stays short:
 *   ?part=tick       hourly from the host's timer: the week's batch (5 samples), replies, sends and follow-ups
 *   ?part=inbox      once a day from GitHub, in case the timer missed: the week's batch and replies
 *   ?part=replies    check Gmail, ping you right away about new replies, and send what you approved
 *   ?part=send       send what you approved (weekdays 9 AM to 5 PM, a few per call)
 *   ?part=followups  send up to 5 due follow-ups; call again while { more: true }
 *   ?part=resend     send the brief now, with today's numbers (run by hand)
 *   ?part=brief      status for the morning check: was a brief sent today, any error, is it in the Inbox. None is ever
 *                    due: Anthony reviews in the app (Dec 24, 2026)
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return new NextResponse("Unauthorized", { status: 401 });
  const part = new URL(req.url).searchParams.get("part") || "inbox";
  try {
    if (part === "tick") {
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
      const { picked } = await autoPick();
      if (!gmailConfigured()) return NextResponse.json({ picked, skipped: "Gmail not configured" });
      const result = await checkInbox();
      await pingReplies(result.replyIds);
      return NextResponse.json({ ...result, picked });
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
      return NextResponse.json({ due: false, sentToday: sent, lastBriefDate: s.last_brief_date || "", lastError: s.last_brief_error || "", guard });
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
