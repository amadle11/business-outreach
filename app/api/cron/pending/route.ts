import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { cronAuthorized } from "@/lib/cron";

export const dynamic = "force-dynamic";

/** Cheap check the GitHub worker runs first, so it only installs Chrome when there's work to do. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const r = (await one<{ builds: number; shots: number }>(`SELECT
    (SELECT count(*) FROM businesses WHERE status='queued') AS builds,
    (SELECT count(*) FROM businesses b WHERE lead_type='outdated' AND status IN ('new','queued','approved')
       AND listed_website IS NOT NULL AND NOT EXISTS (SELECT 1 FROM shots s WHERE s.business_id=b.id)) AS shots`))!;
  return NextResponse.json({ builds: Number(r.builds), shots: Number(r.shots), work: Number(r.builds) + Number(r.shots) });
}
