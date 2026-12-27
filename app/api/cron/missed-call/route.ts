import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { getBusiness } from "@/lib/businesses";
import { missedCallPlan } from "@/lib/missed-call";

/** Where a phone provider will report a missed call. Until there is one it only says what would be sent. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = await getBusiness(Number(((await req.json().catch(() => ({}))) as { id?: number }).id));
  if (!b) return NextResponse.json({ error: "no such business" }, { status: 404 });
  const p = missedCallPlan(b);
  return NextResponse.json({ sent: false, why: "no phone provider is connected", wouldSend: p.text });
}
