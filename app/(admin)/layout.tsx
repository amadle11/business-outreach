import { one } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import Nav from "@/components/Nav";
import Motion from "@/components/Motion";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  const c = await one<{ replies: number; pipeline: number; calls: number }>(
    `SELECT (SELECT count(*) FROM businesses WHERE needs_response=1) AS replies,
      (SELECT count(*) FROM businesses WHERE status IN ('new','approved')) AS pipeline,
      (SELECT count(*) FROM businesses WHERE status='to_call' AND (follow_up_at IS NULL OR follow_up_at <= date('now'))) AS calls`,
  );
  return (
    <>
      <Nav
        counts={{ today: Number(c?.replies ?? 0), pipeline: Number(c?.pipeline ?? 0), calls: Number(c?.calls ?? 0) }}
        live={s.live_sending === "1"}
      />
      <main className="page">{children}</main>
      <Motion />
    </>
  );
}
