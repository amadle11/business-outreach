import { one } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import Nav from "@/components/Nav";
import Motion from "@/components/Motion";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  const replies = Number((await one<{ n: number }>("SELECT count(*) AS n FROM businesses WHERE needs_response=1"))?.n ?? 0);
  return (
    <>
      <Nav replies={replies} live={s.live_sending === "1"} />
      <main className="page">{children}</main>
      <Motion />
    </>
  );
}
