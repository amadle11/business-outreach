/**
 * Photos for a sample: real pictures of the town and the trade from Wikimedia Commons (free to use, with credit),
 * or Unsplash when there's a key. A photo that's already on another sample is never offered again.
 */
import { photoKey } from "./uniqueness";

export type Photo = { url: string; thumb: string; what: string; credit: string; page: string; download?: string };

const strip = (s: string | undefined) => (s ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

type CommonsPage = {
  title: string;
  imageinfo?: { thumburl: string; url: string; width: number; height: number; mime: string; descriptionurl: string; extmetadata?: Record<string, { value: string }> }[];
};

export async function commonsPhotos(search: string, used: Set<string>, n = 4): Promise<Photo[]> {
  const q = new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrnamespace: "6", gsrlimit: "20", gsrsearch: `${search} filetype:bitmap`,
    prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "1600",
  });
  const r = await fetch(`https://commons.wikimedia.org/w/api.php?${q}`, { headers: { "user-agent": "sample-site-builder/2.0" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) return [];
  const pages = Object.values(((await r.json()) as { query?: { pages: Record<string, CommonsPage> } }).query?.pages ?? {});
  const out: Photo[] = [];
  for (const p of pages) {
    const i = p.imageinfo?.[0];
    if (!i || i.mime !== "image/jpeg" || i.width < 1600 || i.width / i.height < 0.6 || i.width / i.height > 2.4) continue;
    const license = strip(i.extmetadata?.LicenseShortName?.value);
    if (!/^(cc0|public domain|pd|cc by)/i.test(license) || used.has(photoKey(i.thumburl))) continue;
    out.push({
      url: i.thumburl,
      thumb: i.thumburl.replace(/\/\d+px-/, "/500px-"),
      what: strip(i.extmetadata?.ImageDescription?.value).slice(0, 160) || p.title.replace(/^File:|\.\w+$/g, ""),
      credit: `${strip(i.extmetadata?.Artist?.value).slice(0, 60) || "Wikimedia Commons"}, ${license}`,
      page: i.descriptionurl,
    });
    if (out.length >= n) break;
  }
  return out;
}

export async function unsplashPhotos(search: string, used: Set<string>, n = 4): Promise<Photo[]> {
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) return [];
  const r = await fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(search)}&per_page=15&content_filter=high`, {
    headers: { Authorization: `Client-ID ${key}`, "Accept-Version": "v1" },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) return [];
  const j = (await r.json()) as {
    results: { urls: { raw: string; small: string }; alt_description: string | null; user: { name: string; links: { html: string } }; links: { download_location: string } }[];
  };
  return j.results
    .map((x) => ({
      url: `${x.urls.raw}&w=1600&q=80&auto=format&fit=crop`,
      thumb: x.urls.small,
      what: x.alt_description || search,
      credit: `${x.user.name}, Unsplash`,
      page: `${x.user.links.html}?utm_source=anthony_builds&utm_medium=referral`,
      download: x.links.download_location,
    }))
    .filter((p) => !used.has(photoKey(p.url)))
    .slice(0, n);
}

/** Up to `max` photos over all the searches, none of them twice. */
export async function findPhotos(searches: string[], used: Set<string>, max = 10): Promise<Photo[]> {
  const out: Photo[] = [];
  const mine = new Set(used);
  for (const s of searches.slice(0, 6)) {
    const got = [...(await unsplashPhotos(s, mine, 2).catch(() => [])), ...(await commonsPhotos(s, mine, 3).catch(() => []))];
    for (const p of got) {
      if (out.length >= max) return out;
      mine.add(photoKey(p.url));
      out.push(p);
    }
  }
  return out;
}

/** Unsplash asks apps to report when a photo is really used. */
export async function reportUse(html: string, photos: Photo[]) {
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) return;
  for (const p of photos)
    if (p.download && html.includes(p.url.split("?")[0])) await fetch(p.download, { headers: { Authorization: `Client-ID ${key}` } }).catch(() => {});
}
