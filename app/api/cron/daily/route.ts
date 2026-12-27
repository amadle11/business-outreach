import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { checkInbox } from "@/lib/inbox";
import { sendDueFollowups } from "@/lib/send";
import { gmailConfigured } from "@/lib/mail";
import { autoPick, autoSend, pingReplies } from "@/lib/autopilot";
import { watchReviews } from "@/lib/reviews";

export const maxDuration = 26;

/**
 * Background jobs, split so each request stays short:
 *   ?part=tick       hourly from the host's timer (off for now): the week's batch, replies, sends and follow ups
 *   ?part=inbox      once a day from GitHub: the week's batch, replies, new reviews for clients who have that switched on
 *   ?part=replies    check Gmail, tell you right away about new replies, and send what you approved
 *   ?part=send       send what you approved (weekdays 9 AM to 5 PM, a few per call)
 *   ?part=followups  send up to 5 due follow ups; call again while { more: true }
 *   ?part=batch      pick the week's batch now, by hand, with Autopilot off. Website samples in it cost money to build.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return new NextResponse("Unauthorized", { status: 401 });
  const part = new URL(req.url).searchParams.get("part") || "inbox";
  const err = (e: unknown) => ({ error: String(e) });
  try {
    if (part === "batch") return NextResponse.json(await autoPick(true));
    if (part === "send") return NextResponse.json(await autoSend());
    if (part === "followups") return NextResponse.json(await sendDueFollowups(5));
    const { picked } = part === "replies" ? { picked: [] } : await autoPick();
    const reviews = part === "inbox" ? await watchReviews().catch(err) : undefined;
    if (!gmailConfigured()) return NextResponse.json({ picked, reviews, skipped: "Gmail not configured" });
    const result = await checkInbox();
    await pingReplies(result.replyIds);
    const sent = part === "inbox" ? undefined : await autoSend().catch(err);
    const followups = part === "tick" ? await sendDueFollowups(2).catch(err) : undefined;
    return NextResponse.json({ ...result, picked, reviews, sent, followups });
  } catch (e) {
    const x = e as { responseText?: string; response?: string };
    return NextResponse.json({ error: String(e), detail: x?.responseText || x?.response || "", more: false }, { status: 500 });
  }
}
