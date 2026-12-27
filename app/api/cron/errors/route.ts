import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { cronAuthorized } from "@/lib/cron";

export const dynamic = "force-dynamic";

/** The last page crashes, newest first (saved by instrumentation.ts, contact details removed). */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const r = await one<{ value: string }>("SELECT value FROM settings WHERE key='error_log'");
  return NextResponse.json({ errors: JSON.parse(r?.value ?? "[]") });
}
