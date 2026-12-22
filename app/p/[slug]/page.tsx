import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import PreviewSite from "@/components/PreviewSite";
import { getBySlug } from "@/lib/businesses";
import { getSettings, type Settings } from "@/lib/settings";
import type { Business } from "@/lib/types";
import { logEvent, run } from "@/lib/db";
import { COOKIE, sessionValue } from "@/lib/auth";
import { ensurePhotos } from "@/lib/places";
import { STATIC_SITES } from "@/lib/staticSites";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const b = await getBySlug((await params).slug);
  return { title: b ? `${b.name} | ${b.city ?? ""}` : "Not found", robots: { index: false } };
}

export default async function Preview({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ src?: string }>;
}) {
  const { slug } = await params;
  const { src } = await searchParams;
  const found = await getBySlug(slug);
  if (!found || found.status === "opted_out") notFound();
  const staticSrc = STATIC_SITES[slug];
  const b = found.custom_html || staticSrc ? found : await ensurePhotos(found);
  const s = await getSettings();

  // Count a view only when it's the business (not you, logged in) and not already counted as a QR scan.
  const isMe = (await cookies()).get(COOKIE)?.value === (await sessionValue());
  if (!isMe && src !== "qr" && !["new", "queued", "approved"].includes(b.status)) {
    await run("UPDATE businesses SET views = views + 1 WHERE id = ?", [b.id]);
    await logEvent(b.id, "view", `Sample site opened${src ? ` (from ${src})` : ""}`);
  }
  if (staticSrc) return <CustomSite b={b} s={s} src={staticSrc} />;
  if (b.custom_html) return <CustomSite b={b} s={s} />;
  return <PreviewSite b={b} s={s} />;
}

/** A homepage built for this business: shown full screen under a one-line note saying it's a sample. */
function CustomSite({ b, s, src }: { b: Business; s: Settings; src?: string }) {
  const tel = s.my_phone ? s.my_phone.replace(/[^\d+]/g, "") : "";
  return (
    <div style={{ position: "fixed", inset: 0, display: "flex", flexDirection: "column", background: "#fff" }}>
      <div
        style={{
          background: "#0c0c0e",
          color: "#d4d4d8",
          font: "13px/1.4 system-ui, -apple-system, sans-serif",
          textAlign: "center",
          padding: "8px 16px",
          flex: "none",
        }}
      >
        A free {b.lead_type === "outdated" ? "redesign" : "website"} sample made for {b.name} by {s.my_name}.{" "}
        {tel ? (
          <>
            Like it? Call or text{" "}
            <a href={`tel:${tel}`} style={{ color: "#fff", fontWeight: 600 }}>
              {s.my_phone}
            </a>
          </>
        ) : (
          "Like it? Reply to my message"
        )}
      </div>
      <iframe
        data-custom-site="" // how the quality check finds this frame (lib/capture.ts)
        {...(src ? { src } : { srcDoc: b.custom_html! })}
        title={b.name}
        style={{ flex: 1, width: "100%", border: 0, display: "block" }}
      />
    </div>
  );
}
