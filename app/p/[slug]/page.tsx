import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { getBySlug } from "@/lib/businesses";
import { getSettings, type Settings } from "@/lib/settings";
import type { Business } from "@/lib/types";
import { logEvent, run } from "@/lib/db";
import { COOKIE, sessionValue } from "@/lib/auth";
import { offerLook } from "@/lib/offer";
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
  // No sample, no page: there are no stand-in designs.
  if (!found?.custom_html || found.status === "opted_out") notFound();
  const b = found;
  const s = await getSettings();

  // Count a view only when it's the business (not you, logged in) and not already counted as a QR scan.
  const isMe = (await cookies()).get(COOKIE)?.value === (await sessionValue());
  if (!isMe && src !== "qr" && !["new", "queued", "approved"].includes(b.status)) {
    await run("UPDATE businesses SET views = views + 1 WHERE id = ?", [b.id]);
    await logEvent(b.id, "view", `Sample site opened${src ? ` (from ${src})` : ""}`);
  }
  return <CustomSite b={b} s={s} />;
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
