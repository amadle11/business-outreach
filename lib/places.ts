import { all, logEvent, run } from "./db";
import { insertBusiness } from "./businesses";
import { profileFor } from "./profiles";
import { getSettings, lines, setSetting } from "./settings";
import { isExcluded } from "./exclude";
import { opsTracks } from "./tracks";
import type { Review } from "./types";
import { addressPart, type AddressComponent } from "./address";

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.addressComponents",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.regularOpeningHours",
  "places.rating",
  "places.userRatingCount",
  "places.reviews",
  "places.photos",
  "places.googleMapsUri",
  "places.primaryType",
  "places.primaryTypeDisplayName",
  "places.types",
  "places.businessStatus",
  "places.location",
].join(",");

/** Listing "websites" that are really just social/listing pages. These count as having no site. */
const NOT_A_WEBSITE =
  /(facebook\.com|fb\.me|instagram\.com|yelp\.com|linktr\.ee|business\.site|tiktok\.com|twitter\.com|x\.com|nextdoor\.com|google\.com|g\.page|square\.site|toasttab\.com|doordash\.com|grubhub\.com|ubereats\.com|seamless\.com|booksy\.com|vagaro\.com|styleseat\.com|schedulicity\.com)/i;

/** Never pitched: teams, venues and public offices. */
const NOT_OURS = /\b(arena|stadium|sports? (?:team|club|league)|athletic|township of|city of|county of|board of education|public school)\b/i;

type PlaceApi = {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  addressComponents?: AddressComponent[];
  nationalPhoneNumber?: string;
  websiteUri?: string;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  rating?: number;
  userRatingCount?: number;
  reviews?: {
    rating?: number;
    text?: { text: string };
    originalText?: { text: string };
    authorAttribution?: { displayName?: string };
    relativePublishTimeDescription?: string;
  }[];
  photos?: { name: string; authorAttributions?: { displayName?: string }[] }[];
  googleMapsUri?: string;
  primaryType?: string;
  primaryTypeDisplayName?: { text: string };
  types?: string[];
  businessStatus?: string;
  location?: { latitude: number; longitude: number };
};

async function searchText(query: string, key: string): Promise<PlaceApi[]> {
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": FIELD_MASK,
    },
    body: JSON.stringify({ textQuery: query, pageSize: 20, regionCode: "US" }),
  });
  if (!res.ok) throw new Error(`Places API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = (await res.json()) as { places?: PlaceApi[] };
  return json.places ?? [];
}

function comp(p: PlaceApi, type: string, short = false) {
  return addressPart(p.addressComponents, type, short);
}

export type FindResult = {
  batchId: number;
  added: number;
  totalAdded: number;
  done: boolean;
  searched: string[];
  skipped: number;
  errors: string[];
};

/**
 * One small step of the weekly search (a few Google searches), so each request stays well inside
 * hosting time limits. Call repeatedly until `done`. `fresh` starts a new weekly run.
 */
export async function findLeadsChunk(opts: { fresh?: boolean; maxSearches?: number; cap?: number } = {}): Promise<FindResult> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) throw new Error("GOOGLE_PLACES_API_KEY is not set");
  const s = await getSettings();
  const towns = lines(s.towns);
  const cats = lines(s.categories);
  const cap = opts.cap ?? (Number(s.weekly_lead_cap) || 30);
  const minReviews = Number(s.min_reviews) || 0;
  const mode = s.lead_types; // "outdated" | "no_site" | "both"
  // Sites still need checking, and many will turn out fine, so collect more candidates than the cap.
  const limit = mode === "no_site" ? cap : cap * 2;
  const pairs = towns.flatMap((t) => cats.map((c) => `${c} in ${t}`));
  const opsPairs = s.ops_lane === "1" ? lines(s.ops_towns).flatMap((t) => lines(s.ops_categories).map((c) => `${c} in ${t}`)) : [];
  if (!pairs.length) throw new Error("Add at least one town and one category in Settings");

  let batchId = Number(s.run_batch) || 0;
  let runAdded = Number(s.run_added) || 0;
  let runSearches = Number(s.run_searches) || 0;
  if (opts.fresh || !batchId) {
    const b = await run("INSERT INTO batches (source) VALUES ('google_places')");
    batchId = Number(b.lastInsertRowid);
    runAdded = 0;
    runSearches = 0;
  }

  const known = new Set(
    (await all<{ place_id: string }>("SELECT place_id FROM businesses WHERE place_id IS NOT NULL")).map(
      (r) => r.place_id,
    ),
  );
  const suppressed = new Set((await all<{ value: string }>("SELECT value FROM suppression")).map((r) => r.value));

  let cursor = Number(s.search_cursor) || 0;
  let opsCursor = Number(s.ops_cursor) || 0;
  let added = 0;
  let skipped = 0;
  const searched: string[] = [];
  const errors: string[] = [];
  const maxSearches = opts.maxSearches ?? 3;

  // Each lane walks through its own town and business type pairs, continuing from where it last stopped. Two of every
  // three searches look for Systems and Automations leads, the third for a website lead.
  while (searched.length < maxSearches && runSearches < pairs.length && runAdded + added < limit) {
    const ops = opsPairs.length > 0 && runSearches % 3 < 2;
    // A step of 7 mixes the kinds of business instead of finding twenty printers in a row.
    const query = ops ? opsPairs[(opsCursor++ * (opsPairs.length % 7 ? 7 : 1)) % opsPairs.length] : pairs[cursor++ % pairs.length];
    runSearches++;
    searched.push(query);
    let places: PlaceApi[] = [];
    try {
      places = await searchText(query, key);
    } catch (e) {
      errors.push(String(e));
      break;
    }
    for (const p of places) {
      if (runAdded + added >= limit) break;
      if (known.has(p.id) || suppressed.has(p.id) || isExcluded({ name: p.displayName?.text ?? null, category: p.primaryTypeDisplayName?.text })) continue;
      known.add(p.id);
      if (p.businessStatus && p.businessStatus !== "OPERATIONAL") continue;
      const state = comp(p, "administrative_area_level_1", true);
      if (state && state !== "NJ") continue;
      let site = p.websiteUri;
      // Google sometimes lists a google.com/url?q=<real site> redirect: unwrap it.
      const wrapped = site?.match(/google\.[a-z.]+\/url\?(?:.*&)?q=([^&]+)/i)?.[1];
      if (wrapped) site = decodeURIComponent(wrapped);
      const hasRealSite = !!site && !NOT_A_WEBSITE.test(site);
      if (ops && (!hasRealSite || NOT_OURS.test(p.displayName?.text ?? ""))) continue;
      if (!ops && hasRealSite && mode === "no_site") {
        skipped++;
        continue;
      }
      if (!ops && !hasRealSite && mode === "outdated") continue;
      if ((p.userRatingCount ?? 0) < minReviews) continue;
      if (!p.nationalPhoneNumber && !p.formattedAddress) continue;

      const types = p.types ?? [];
      const num = comp(p, "street_number");
      const route = comp(p, "route");
      const sub = comp(p, "subpremise");
      const reviews: Review[] = (p.reviews ?? []).map((r) => ({
        author: r.authorAttribution?.displayName ?? "Google user",
        rating: r.rating ?? 0,
        text: r.text?.text ?? r.originalText?.text ?? "",
        when: r.relativePublishTimeDescription ?? "",
      }));
      await insertBusiness({
        place_id: p.id,
        batch_id: batchId,
        name: p.displayName?.text ?? "Unknown business",
        category: p.primaryTypeDisplayName?.text ?? query.split(" in ")[0],
        primary_type: p.primaryType ?? null,
        types,
        profile: profileFor(types, query).key,
        address: p.formattedAddress ?? null,
        street: num && route ? `${num} ${route}${sub ? ` #${sub}` : ""}` : null,
        city: comp(p, "locality") ?? comp(p, "sublocality") ?? comp(p, "administrative_area_level_3"),
        state,
        zip: comp(p, "postal_code"),
        phone: p.nationalPhoneNumber ?? null,
        socials: site && !hasRealSite ? [site] : [],
        listed_website: site ?? null,
        hours: p.regularOpeningHours?.weekdayDescriptions ?? [],
        rating: p.rating ?? null,
        review_count: p.userRatingCount ?? null,
        reviews,
        photos: (p.photos ?? []).slice(0, 6).map((ph) => ({
          name: ph.name,
          attribution: ph.authorAttributions?.[0]?.displayName,
        })),
        maps_url: p.googleMapsUri ?? null,
        lat: p.location?.latitude ?? null,
        lng: p.location?.longitude ?? null,
        business_status: p.businessStatus ?? null,
        search_query: query,
        lead_type: ops ? "has_site" : hasRealSite ? "outdated" : "no_site",
        tracks: ops ? opsTracks(query) : "sites",
        // Everyone stays hidden until checked: real sites get audited, "no site" ones get a search
        // for a website Google doesn't know about.
        status: "checking",
      });
      added++;
    }
  }

  runAdded += added;
  const done = errors.length > 0 || runAdded >= limit || runSearches >= pairs.length;
  await setSetting("last_batch", String(batchId));
  await setSetting("search_cursor", String(cursor % pairs.length));
  if (opsPairs.length) await setSetting("ops_cursor", String(opsCursor % opsPairs.length));
  await setSetting("run_batch", done ? "" : String(batchId));
  await setSetting("run_added", String(runAdded));
  await setSetting("run_searches", String(runSearches));
  const summary = `${runAdded} new leads from ${runSearches} searches`;
  await run("UPDATE batches SET found = ?, summary = ? WHERE id = ?", [runAdded, summary, batchId]);
  if (done) await logEvent(null, "lead_search", summary + (errors.length ? ` (error: ${errors[0]})` : ""), { errors });
  return { batchId, added, totalAdded: runAdded, done, searched, skipped, errors };
}

/**
 * Leads saved without Google photos or reviews get them filled in the first time their sample site is
 * opened (or before an AI build). Stores "[ ]" when Google has none, so it only asks once.
 */
export async function ensurePhotos<T extends { id: number; place_id: string | null; photos: string | null; reviews: string | null }>(b: T): Promise<T> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  const needPhotos = !b.photos || b.photos === "[]";
  const needReviews = !b.reviews || b.reviews === "[]";
  if (!key || !b.place_id || (!needPhotos && !needReviews)) return b;
  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(b.place_id)}`, {
      headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "photos,reviews" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return b;
    const p = (await res.json()) as Pick<PlaceApi, "photos" | "reviews">;
    const next = { ...b };
    if (needPhotos) {
      const photos = (p.photos ?? []).slice(0, 8).map((ph) => ({ name: ph.name, attribution: ph.authorAttributions?.[0]?.displayName }));
      next.photos = photos.length ? JSON.stringify(photos) : "[ ]";
      await run("UPDATE businesses SET photos = ? WHERE id = ?", [next.photos, b.id]);
    }
    if (needReviews) {
      const reviews: Review[] = (p.reviews ?? []).map((r) => ({
        author: r.authorAttribution?.displayName ?? "Google user",
        rating: r.rating ?? 0,
        text: r.text?.text ?? r.originalText?.text ?? "",
        when: r.relativePublishTimeDescription ?? "",
      }));
      next.reviews = reviews.length ? JSON.stringify(reviews) : "[ ]";
      await run("UPDATE businesses SET reviews = ? WHERE id = ?", [next.reviews, b.id]);
    }
    return next;
  } catch {
    return b;
  }
}

/** The reviews on Google right now, as saved JSON; the saved ones if Google can't be asked. */
export async function freshReviews(b: { id: number; place_id: string | null; reviews: string | null }): Promise<string | null> {
  if (!b.place_id) return b.reviews;
  return (await ensurePhotos({ id: b.id, place_id: b.place_id, photos: "[ ]", reviews: null })).reviews ?? b.reviews;
}
