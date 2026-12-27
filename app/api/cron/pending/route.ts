import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { IS_SITE } from "@/lib/tracks";
import { cronAuthorized } from "@/lib/cron";

export const dynamic = "force-dynamic";

/** Cheap check the GitHub worker runs first, so it only installs Chrome when there's work to do. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const r = (await one<{ builds: number; shots: number; qa: number; emails: number }>(`SELECT
    (SELECT count(*) FROM businesses WHERE (email IS NULL OR (email_checked_at IS NULL AND email_confirmed=0)) AND listed_website IS NOT NULL AND is_sample=0
       AND status IN ('approved','queued','new')
       AND (email_checked_at IS NULL OR email_checked_at < datetime('now','-14 days'))) AS emails,
    (SELECT count(*) FROM businesses WHERE status='queued' AND ${IS_SITE}) AS builds,
    (SELECT count(*) FROM businesses WHERE status='approved' AND qa_status IS NULL AND custom_html IS NOT NULL AND is_sample=0 AND ${IS_SITE}) AS qa,
    (SELECT count(*) FROM businesses b WHERE lead_type='outdated' AND status IN ('new','queued','approved')
       AND listed_website IS NOT NULL AND NOT EXISTS (SELECT 1 FROM shots s WHERE s.business_id=b.id)) AS shots`))!;
  const emails = Number(r.emails);
  return NextResponse.json({ builds: Number(r.builds), shots: Number(r.shots), qa: Number(r.qa), emails, work: Number(r.builds) + Number(r.shots) + Number(r.qa) + emails });
}
