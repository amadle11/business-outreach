import { notFound, redirect } from "next/navigation";
import PreviewSite from "@/components/PreviewSite";
import { getBySlug } from "@/lib/businesses";
import { getSettings } from "@/lib/settings";
import { pageFromSegment } from "@/lib/sitekit";
import { ensurePhotos } from "@/lib/places";
import { STATIC_SITES } from "@/lib/staticSites";

export const dynamic = "force-dynamic";

const TITLES = { offer: "", about: "About", visit: "Visit" } as const;

export async function generateMetadata({ params }: { params: Promise<{ slug: string; page: string }> }) {
  const { slug, page } = await params;
  const b = await getBySlug(slug);
  const which = pageFromSegment(page);
  if (!b || !which || which === "home") return { title: "Not found" };
  const label = which === "offer" ? (page === "menu" ? "Menu" : "Services") : TITLES[which];
  return { title: `${label} | ${b.name}`, robots: { index: false } };
}

/** The inner pages of the standard sample site: /p/[slug]/menu (or /services), /about and /visit. Views are only counted on the home page. */
export default async function PreviewPage({ params }: { params: Promise<{ slug: string; page: string }> }) {
  const { slug, page } = await params;
  const which = pageFromSegment(page);
  const found = await getBySlug(slug);
  if (!found || found.status === "opted_out" || !which) notFound();
  // A custom-built site is one file with its own pages, shown at the main address.
  if (found.custom_html || STATIC_SITES[slug]) redirect(`/p/${slug}`);
  const b = await ensurePhotos(found);
  const s = await getSettings();
  return <PreviewSite b={b} s={s} page={which} />;
}
