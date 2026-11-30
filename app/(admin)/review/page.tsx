import { all } from "@/lib/db";
import { channelFor } from "@/lib/businesses";
import { getSettings, setupProblems } from "@/lib/settings";
import { parseJson, type Business, type Review } from "@/lib/types";
import { getProfile } from "@/lib/profiles";
import { lobMode } from "@/lib/postcard";
import ReviewBoard, { type ReviewLead } from "./ReviewBoard";

export default async function ReviewPage() {
  const s = await getSettings();
  const rows = await all<Business>(
    "SELECT * FROM businesses WHERE status IN ('new','queued','approved') ORDER BY lead_type = 'outdated' DESC, site_score DESC, rating IS NULL, review_count DESC, id",
  );
  const shotIds = new Set(
    (await all<{ business_id: number }>("SELECT business_id FROM shots WHERE kind='desktop'")).map((r) => Number(r.business_id)),
  );
  const leads: ReviewLead[] = rows.map((b) => ({
    id: b.id,
    name: b.name,
    status: b.status,
    isSample: !!b.is_sample,
    category: b.category,
    design: getProfile(b.profile).label,
    address: b.address,
    mailable: !!(b.street && b.city && b.zip),
    phone: b.phone,
    email: b.email,
    socials: parseJson<string[]>(b.socials, []),
    hours: parseJson<string[]>(b.hours, []),
    rating: b.rating,
    reviewCount: b.review_count,
    reviews: parseJson<Review[]>(b.reviews, []),
    photos: parseJson<{ name: string }[]>(b.photos, []).map((p) => p.name),
    mapsUrl: b.maps_url,
    query: b.search_query,
    slug: b.slug,
    channel: channelFor(b, s.outreach_mode),
    found: b.created_at,
    leadType: b.lead_type,
    currentSite: b.lead_type === "outdated" ? b.listed_website : null,
    siteScore: b.site_score,
    siteIssues: parseJson<string[]>(b.site_issues, []),
    hasShots: shotIds.has(b.id),
    custom: !!b.custom_html,
    builtAt: b.custom_built_at,
    buildError: b.build_error,
    buildAttempts: b.build_attempts ?? 0,
    buildNotes: b.build_notes,
  }));
  const probs = setupProblems(s);
  return (
    <ReviewBoard
      leads={leads}
      live={s.live_sending === "1"}
      lob={lobMode()}
      blockers={{ email: probs.email, postcard: probs.postcard }}
    />
  );
}
