import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { getBySlug } from "@/lib/businesses";
import { getSettings, type Settings } from "@/lib/settings";
import type { Business } from "@/lib/types";
import { logEvent, run } from "@/lib/db";
import { COOKIE, sessionValue } from "@/lib/auth";
import { offerLook } from "@/lib/offer";
import { leadTrack } from "@/lib/tracks";
import Sample from "./Offer";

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
  const b = found, track = leadTrack(b);
  // No sample, no page: there are no stand-in designs. A demo page exists only while its lead is in the batch or after.
  if (track.demo ? ["new", "queued", "checking", "modern_site", "removed"].includes(b.status) : !b.custom_html) notFound();
  const s = await getSettings();

  // Count a view only when it's the business (not you, logged in).
  const isMe = (await cookies()).get(COOKIE)?.value === (await sessionValue());
  if (!isMe && !["new", "queued", "approved"].includes(b.status)) {
    await run("UPDATE businesses SET views = views + 1 WHERE id = ?", [b.id]);
    await logEvent(b.id, "view", `${track.demo ? "Demo" : "Sample"} opened${src ? ` (from ${src})` : ""}`);
  }
  return track.demo ? <Demo b={b} s={s} src={`${track.demo}?for=${encodeURIComponent(b.name)}`} /> : <CustomSite b={b} s={s} />;
}

/** A homepage built for this business, under a one-line note saying it's a sample, with what comes with it below. */
function CustomSite({ b, s }: { b: Business; s: Settings }) {
  return (
    <Sample
      html={b.custom_html!}
      name={b.name}
      short={b.name.replace(/,?\s+(LLC|Inc|Corp|Co)\.?$/i, "")}
      note={`A free ${b.lead_type === "outdated" ? "redesign" : "website"} sample made for ${b.name} by ${s.my_name}.`}
      look={offerLook(b)}
      tel={s.my_phone ? s.my_phone.replace(/[^\d+]/g, "") : ""}
      phone={s.my_phone}
      me={s.my_name}
    />
  );
}

/** The finished demo for a Systems or Automations lead, under one line that says what it is. */
function Demo({ b, s, src }: { b: Business; s: Settings; src: string }) {
  const tel = s.my_phone.replace(/[^\d+]/g, "");
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100dvh", background: "#e9edf8", font: "15px/1.35 system-ui, -apple-system, sans-serif" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "2px 20px", padding: "8px 16px", background: "#fff", color: "#17245e", textAlign: "center" }}>
        <span>A demo {s.my_name} made for {b.name}. {tel ? <>Like it? Call or text <a href={`tel:${tel}`} style={{ color: "inherit", fontWeight: 600, whiteSpace: "nowrap" }}>{s.my_phone}</a></> : "Like it? Reply to my email."}</span>
        <a href="/offer/" target="_blank" rel="noreferrer" style={{ color: "inherit", fontWeight: 600, padding: "6px 0" }}>How I work</a>
      </div>
      <iframe src={src} title={`Demo for ${b.name}`} style={{ flex: 1, width: "100%", border: 0, minHeight: 0 }} />
    </div>
  );
}
