/**
 * Background worker, run by GitHub Actions (it needs a real browser and can take minutes, which the app's host can't do).
 *
 * 1. Screenshots: for every "outdated site" lead, saves what their current site looks like.
 * 2. Email finder: reads leads' own sites in a real browser for an address, and checks addresses already saved.
 * 3. Builds: every sample starts from its own one-line design brief (fonts, palette, sections, photo plan), written
 *    knowing what the other samples already use. There is no template and no stand-in design.
 * 4. Quality check (lib/judge.ts): hard rules, then a score out of 10 against a real, well-designed local business
 *    site. Under 8, or any hard failure, goes back to the designer; one that can't be fixed is designed again from a
 *    new brief, and after three tries it's held back with the reason.
 *
 * Env: APP_URL, CRON_SECRET, ANTHROPIC_API_KEY, CHROME_PATH (path to Chrome). It reaches the database only through the app.
 * Optional: UNSPLASH_ACCESS_KEY (more photos; Wikimedia Commons needs no key), SKIP_EMAILS=1, REBUILD_HELD=1 (try
 * held-back samples again), ONLY_ID (one lead), BUILD_LIMIT (default 6), SKIP_SHOTS=1, SKIP_BUILDS=1,
 * MAX_FIXES=0 (score only, no paid corrections), OUT_DIR.
 */
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { parseJson, type Business, type Review } from "../lib/types";
import { capture, type Capture } from "../lib/capture";
import { judge, kindOfReference, openReference, type Reference } from "../lib/judge";
import { findPhotos, reportUse, type Photo } from "../lib/photos";
import { brandClash, photoKey, sameOrder, type Other, type Print } from "../lib/uniqueness";
import { bestEmail, contactLinks, extractEmails, looksHacked, onSharedSite } from "../lib/audit";
import { textOf, wrongTrade } from "../lib/trade";

const APP_URL = (process.env.APP_URL || "https://anthony-builds.amadle11.workers.dev").replace(/\/$/, "");
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const ONLY_ID = process.env.ONLY_ID ? Number(process.env.ONLY_ID) : null;
const BUILD_LIMIT = Number(process.env.BUILD_LIMIT || 6);
const CRON_SECRET = process.env.CRON_SECRET || "";

/** The worker never touches the database directly: it asks the app for work and hands results back. */
async function api<T>(method: "GET" | "POST", query = "", body?: unknown): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${APP_URL}/api/worker${query}`, {
        method,
        headers: { authorization: `Bearer ${CRON_SECRET}`, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) throw new Error(`App said HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
      return (await r.json()) as T;
    } catch (e) {
      if (i >= 2) throw e;
      await new Promise((res) => setTimeout(res, 3000 * (i + 1)));
    }
  }
}
type Jobs = { shots: Business[]; builds: Business[]; qa: Business[]; emails?: Business[] };
const MODEL = "claude-opus-5-5";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const UA_PHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------- browser helpers ----------

async function open(browser: Browser, url: string, phone = false): Promise<Page> {
  const page = await browser.newPage();
  await page.setUserAgent({ userAgent: phone ? UA_PHONE : UA });
  await page.setViewport(
    phone
      ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { width: 1366, height: 850, deviceScaleFactor: 1 },
  );
  let res = null;
  try {
    res = await page.goto(url, { waitUntil: "networkidle2", timeout: 35000 });
  } catch {
    // Slow trackers keep some sites from ever going idle; whatever loaded is good enough.
    res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 }).catch(() => null);
  }
  // Don't save Chrome's own error page or a "blocked" page as if it were their site.
  if (page.url().startsWith("chrome-error:") || (res && res.status() >= 400)) {
    await page.close();
    throw new Error(`Site didn't load (${res ? `HTTP ${res.status()}` : "no response"})`);
  }
  await new Promise((r) => setTimeout(r, 2000));
  return page;
}

async function shoot(page: Page, quality: number) {
  const buf = await page.screenshot({ type: "jpeg", quality });
  return Buffer.from(buf).toString("base64");
}

// ---------- 1. screenshots ----------

async function takeScreenshots(browser: Browser, rows: Business[]) {
  log(`Screenshots needed: ${rows.length}`);
  for (const b of rows) {
    const url = b.listed_website!;
    try {
      const d = await open(browser, url);
      const desktop = await shoot(d, 72);
      await d.close();
      const m = await open(browser, url, true);
      const mobile = await shoot(m, 60);
      await m.close();
      await saveShot(b.id, "desktop", desktop);
      await saveShot(b.id, "mobile", mobile);
      log(`  ✓ ${b.name}`);
    } catch (e) {
      // Mark it so we don't retry forever; the Review page just says screenshots aren't available.
      await saveShot(b.id, "failed", "");
      log(`  ✕ ${b.name}: ${(e as Error).message}`);
    }
  }
}

async function saveShot(id: number, kind: string, data: string) {
  await api("POST", "", { type: "shot", id, kind, data });
}

// ---------- 1b. email finder ----------

const siteHost = (u: string) => new URL(u).host.replace(/^www\./, "");
/**
 * For leads with a website but no email yet. The quick check during the lead search reads plain HTML within the
 * hosting time limit; this opens the site in Chrome, so addresses written in by scripts or site builders show up,
 * and follows contact and about pages. It always records a plain reason when it finds nothing.
 */
async function findEmails(browser: Browser, rows: Business[]) {
  if (!rows.length) return;
  log(`Email finder: ${rows.length} leads with a website and no email`);
  const one = async (b: Business) => {
    const site = /^https?:/i.test(b.listed_website!) ? b.listed_website! : `http://${b.listed_website}`;
    let found: string[] = [];
    let form = false;
    let pages = 0;
    let note = "";
    let hacked = false;
    const theirs = () => bestEmail(found, site, b.name, hacked).email;
    try {
      const home = await open(browser, site);
      const html = await home.content();
      const url = home.url();
      await home.close();
      pages++;
      if (/just a moment|cf-browser-verification|challenge-platform|attention required|access denied/i.test(html.slice(0, 20000)))
        note = "their website blocks automated visits (bot check), so it couldn't be read";
      found = extractEmails(html);
      form = /<form[\s\S]{0,4000}?(<textarea|type=["']email)/i.test(html);
      const fb = /facebook\.com\/(?!sharer|plugins|tr\b|dialog)[\w.-]+/i.test(html);
      hacked = looksHacked(html.replace(/<[^>]+>/g, " "));
      // Never on Facebook and the like: "/contact" there is somebody else's page.
      if (!theirs() && !note && !onSharedSite(url) && !onSharedSite(site)) {
        const h = siteHost(url);
        const tries = [...contactLinks(html, url), ...["/contact", "/contact-us", "/about", "/about-us"].map((p) => new URL(p, url).toString())]
          .filter((u) => {
            try {
              return siteHost(u) === h;
            } catch {
              return false;
            }
          });
        for (const u of [...new Set(tries)].slice(0, 6)) {
          if (theirs()) break;
          try {
            const p = await open(browser, u);
            const ph = await p.content();
            await p.close();
            pages++;
            found = [...new Set([...found, ...extractEmails(ph)])];
            form ||= /<form[\s\S]{0,4000}?(<textarea|type=["']email)/i.test(ph);
          } catch {
            /* a contact link that doesn't load: try the next */
          }
        }
      }
      if (!note && !found.length)
        note = form
          ? `their site has a contact form but no email address (checked ${pages} page${pages > 1 ? "s" : ""})`
          : `no email address anywhere on their site (checked ${pages} page${pages > 1 ? "s" : ""})${fb ? "; they list a Facebook page, which can't be read without logging in" : ""}`;
    } catch (e) {
      note = `their website didn't load (${(e as Error).message.slice(0, 80)})`;
    }
    const pick = bestEmail(found, site, b.name, hacked);
    if (pick.email) note = pick.why;
    else if (pick.why) note = pick.why;
    await api("POST", "", { type: "email", id: b.id, email: pick.email, note });
    // Domain only in the log: GitHub's logs may be public.
    log(`  ${pick.email ? "✉" : "–"} ${b.name}: ${pick.email ? `found (@${pick.email.split("@")[1]})` : note}`);
  };
  const queue = [...rows];
  const worker = async () => {
    for (let b = queue.shift(); b; b = queue.shift())
      await one(b).catch((e) => log(`  ? ${b!.name}: email finder didn't finish (${(e as Error).message})`));
  };
  await Promise.all([worker(), worker(), worker()]);
}

// ---------- 2. research ----------

type SitePage = { url: string; title: string; text: string };
type Research = {
  pages: SitePage[];
  siteImages: { url: string; alt: string; w: number; h: number }[];
  colors: string[];
  logo: string | null;
  screenshot: string | null; // base64 jpeg of their homepage
  photos: { url: string; b64: string | null }[]; // Google listing photos
};
const PAGE_HINT = /menu|about|service|our-story|story|team|special|pricing|price|treatment|gallery|catering|contact|hours/i;

async function readPage(page: Page) {
  return page.evaluate(() => {
    const text = (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    const imgs = Array.from(document.images)
      .map((i) => ({ url: i.currentSrc || i.src, alt: i.alt || "", w: i.naturalWidth, h: i.naturalHeight }))
      .filter((i) => i.url.startsWith("http") && i.w >= 300 && i.h >= 200);
    // Background images on big blocks (hero banners are often done this way).
    const bgs: { url: string; alt: string; w: number; h: number }[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("section, header, div")).slice(0, 400)) {
      const bg = getComputedStyle(el).backgroundImage;
      const m = bg && bg.match(/url\(["']?(https?:[^"')]+)["']?\)/);
      const r = el.getBoundingClientRect();
      if (m && r.width >= 500 && r.height >= 250) bgs.push({ url: m[1], alt: "background", w: Math.round(r.width), h: Math.round(r.height) });
    }
    const logoEl = document.querySelector<HTMLImageElement>(
      'img[src*="logo" i], img[alt*="logo" i], header img, .logo img, #logo img',
    );
    const colors: Record<string, number> = {};
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("a, button, h1, h2, h3, header, nav, footer")).slice(0, 300)) {
      const cs = getComputedStyle(el);
      for (const c of [cs.color, cs.backgroundColor]) {
        if (!c || c === "rgba(0, 0, 0, 0)" || /rgb\((\d+), \1, \1\)/.test(c.replace(/\s/g, " "))) continue;
        colors[c] = (colors[c] || 0) + 1;
      }
    }
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"))
      .map((a) => ({ href: a.href, label: (a.innerText || "").trim().slice(0, 40) }))
      .filter((l) => l.href.startsWith(location.origin) && !l.href.includes("#"));
    return {
      title: document.title,
      text,
      imgs: [...imgs, ...bgs],
      logo: logoEl?.currentSrc || logoEl?.src || null,
      colors: Object.entries(colors).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c]) => c),
      links,
    };
  });
}

async function fetchB64(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) });
    if (!r.ok || !(r.headers.get("content-type") || "").startsWith("image/jpeg")) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length > 3_500_000 ? null : buf.toString("base64");
  } catch {
    return null;
  }
}

async function research(browser: Browser, b: Business): Promise<Research> {
  const out: Research = { pages: [], siteImages: [], colors: [], logo: null, screenshot: null, photos: [] };

  const names = parseJson<{ name: string }[]>(b.photos, []).map((p) => p.name).slice(0, 8);
  for (const n of names) {
    const url = `${APP_URL}/api/photo?name=${encodeURIComponent(n)}&w=1600`;
    // A small copy so Claude can see what each photo shows and pick the right ones.
    const b64 = out.photos.length < 6 ? await fetchB64(`${APP_URL}/api/photo?name=${encodeURIComponent(n)}&w=640`) : null;
    out.photos.push({ url, b64 });
  }

  if (b.listed_website) {
    try {
      const home = await open(browser, b.listed_website);
      out.screenshot = await shoot(home, 70);
      const h = await readPage(home);
      await home.close();
      out.pages.push({ url: b.listed_website, title: h.title, text: h.text.slice(0, 9000) });
      out.logo = h.logo;
      out.colors = h.colors;
      const seen = new Set<string>();
      const imgs = [...h.imgs];
      const subs = h.links
        .filter((l) => PAGE_HINT.test(l.href + " " + l.label))
        .map((l) => l.href.replace(/\/$/, ""))
        .filter((u) => u !== b.listed_website!.replace(/\/$/, "") && !seen.has(u) && seen.add(u))
        .slice(0, 4);
      for (const u of subs) {
        try {
          const p = await open(browser, u);
          const r = await readPage(p);
          await p.close();
          out.pages.push({ url: u, title: r.title, text: r.text.slice(0, 7000) });
          imgs.push(...r.imgs);
        } catch {
          /* skip pages that don't load */
        }
      }
      const seenImg = new Set<string>();
      out.siteImages = imgs.filter((i) => !seenImg.has(i.url) && seenImg.add(i.url)).slice(0, 16);
    } catch (e) {
      log(`  (couldn't read their site: ${(e as Error).message})`);
    }
  }
  return out;
}

// ---------- 3. build with Claude ----------

const SYSTEM = `You are the design lead at a small studio known for giving every client an identity nobody else has. You are making a free sample website for a real local business, to show the owner what theirs could be. The whole pitch is "we already built yours, imagine what we do on purpose", so at first glance, on a phone, it has to look made for them alone. The owner judges two things: does it look like money, and is every word true.

Truth:
- Use only facts from the research supplied or from web searches about this exact business (same name AND town). If a result might be another business, ignore it.
- Never invent prices, menu items, services, years, awards, staff, certifications or numbers. Leave a section out rather than guess.
- Quote only the real reviews supplied, word for word (an ellipsis may trim), with first name and last initial.
- Phone, address and hours match the Google listing exactly.
- Never mention another business or use another trade's copy.

One of one:
- You are given a design brief for this business. Build to it exactly: its fonts, palette, hero and section order. No template, no house style, no habits from other jobs.
- Sections exist because this business needs them: a diner puts the menu and hours up front, a marine shop its services and the engine brands it works on, a cleaner its services, towns and a quote form. If a section could be pasted onto another business unchanged, cut it or rewrite it.
- Include the brief's signature piece, built from their real details.
- Structure follows the business: one long page, or a few pages if there is enough real content for each. Do not pad.

Craft (what a design studio charges for in 2026):
- Type carries it: a real headline that says something only this business would say, a deliberate scale, generous space, body text 16px or larger.
- One clear call to action per screen, usually Call. On phones a pinned bar with it, marked data-callbar, padded for the safe area. Buttons 44px or taller with obvious pressed and focus states.
- Phone first: design at 390px, then compose the desktop layout separately. Nothing cut off, no sideways scrolling, no oversized empty areas, no empty boxes.
- Menus, price lists and hours: a section never splits across columns. Each heading stays with all of its items (break-inside: avoid on the whole section, or a separate grid cell for each one), and the columns end close to the same height. If they can't, use one column. Sections share the same few widths, and a headline never leaves one word alone on its last line (text-wrap: balance).
- Avoid the tells of generated pages: cream with a serif and terracotta; near-black with one neon accent; rows of identical rounded cards with soft shadows; gradient blobs, glass, glows; all-caps tracked labels above headings; one accented word in a headline; dots or slashes between bits of text; arrows on links; numbered markers on things that are not a sequence; every section fading up the same way; count-up numbers.
- Write like a person who knows the shop. No "welcome to", "look no further", "for all your needs", "quality service", "we pride ourselves", "trusted experts", "no job too big". No em dashes.

Photos:
- Use only the image addresses supplied: their own photos and logo first, then the town and trade photos. Look at each one and use it only if it is sharp, shows this trade or this town, and suits the words beside it. Never use a photo twice. A photo of the town or the trade must not be passed off as their shop, work or staff.
- If nothing supplied is good enough, use none, and let type, color, drawing (inline SVG made for them) and layout carry the page.
- Credit supplied photos marked "credit" in small text in the footer, linked to the photo's page.

Build:
- One complete HTML file, no build step. CSS in a <style> tag, Google Fonts by <link>, inline SVG only where it means something.
- Motion with GSAP (https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js and ScrollTrigger.min.js beside it) and Lenis smooth scrolling on computers only (https://unpkg.com/lenis@1/dist/lenis.min.js, pointer: fine, driven by gsap.ticker). One well-made opening and one or two moments that belong to this business, not the same reveal everywhere. Transform, opacity and clip-path only.
- Every library is optional: guard each use, keep all content visible without JavaScript, hide things only after a class is added to <html> and take it off after 2.5s if GSAP never came. Skip motion and Lenis for prefers-reduced-motion.
- The page runs in an iframe made with srcdoc: plain #hash links break, so catch clicks on a[href^="#"] and scroll (or switch page) in JavaScript. Links that leave (tel:, sms:, maps, social, ordering) need target="_top".
- If the brief asks for a quote form, it asks only what this trade needs to know and, on submit, opens a text message to the business's number with the answers filled in (sms: link, target _top), and says so on the button. It never sends or stores anything itself.
- <meta name="viewport" content="width=device-width, initial-scale=1">, exactly one h1, real landmarks, alt text, strong contrast. Purely decorative elements get aria-hidden="true". Never repeat an id, a heading or a paragraph.
- No newsletter, cookie banner, placeholder text, or mention of the studio, AI, or that this is a sample.

Before you answer, look at it as the owner would on their phone. If swapping the name would make it fit a competitor, or if any part looks like a 300 dollar template, redo that part.

Output exactly:
<notes>
4-8 short lines for the person pitching this business: main sources, facts left out because they couldn't be confirmed, anything to double-check.
</notes>
<homepage>
<!DOCTYPE html>
...the complete document...
</homepage>`;


function businessFacts(b: Business, r: Research) {
  const reviews = parseJson<Review[]>(b.reviews, []);
  const hours = parseJson<string[]>(b.hours, []);
  const socials = parseJson<string[]>(b.socials, []);
  const lines = [
    `Business: ${b.name}`,
    `Google category: ${b.category ?? "unknown"} (${b.primary_type ?? ""})`,
    `Address: ${b.address ?? "none listed"}`,
    `Phone: ${b.phone ?? "none listed"}`,
    `Rating: ${b.rating ? `${b.rating} stars from ${b.review_count} Google reviews` : "no ratings yet"}`,
    `Hours:\n${hours.length ? hours.map((h) => "  " + h).join("\n") : "  not listed"}`,
    `Google Maps listing: ${b.maps_url ?? "n/a"}`,
    `Social pages: ${socials.join(", ") || "none listed"}`,
    `Current website: ${b.listed_website ?? "none (they don't have one)"}`,
  ];
  if (b.site_issues) lines.push(`Problems with their current site: ${parseJson<string[]>(b.site_issues, []).join("; ")}`);
  lines.push(
    `\nGoogle reviews (real, may be quoted):\n` +
      (reviews.length
        ? reviews.map((x) => `- ${x.rating}★ by ${x.author} (${x.when}): "${x.text.replace(/\s+/g, " ")}"`).join("\n")
        : "none"),
  );
  if (r.photos.length)
    lines.push(
      `\nGoogle listing photos (usable URLs; the attached images labeled "Google photo N" show what each one is):\n` +
        r.photos.map((p, i) => `- Google photo ${i + 1}: ${p.url}`).join("\n"),
    );
  if (r.logo) lines.push(`\nTheir logo (from current site): ${r.logo}`);
  if (r.colors.length) lines.push(`Colors used on their current site: ${r.colors.join(", ")}`);
  if (r.siteImages.length)
    lines.push(
      `\nImages on their current site (usable URLs):\n` +
        r.siteImages.map((i) => `- ${i.url} (${i.w}x${i.h}${i.alt ? `, alt: "${i.alt.slice(0, 80)}"` : ""})`).join("\n"),
    );
  for (const p of r.pages) lines.push(`\n--- Text from their site: ${p.url} (${p.title}) ---\n${p.text}`);
  return lines.join("\n");
}

// ---------- 3a. the design brief ----------

type Sample = { id: number; name: string; brief: string | null; print: Print | null };
type Brief = {
  brief: string; customers: string; display_font: string; body_font: string;
  palette: { ground: string; ink: string; accent: string; others: string[]; why: string };
  hero: string; sections: string[]; signature: string; photo_searches: string[];
};
/** Standing design rules learned from Anthony's redesign notes, loaded at the start of the run. */
let rules: string[] = [];
const rulesText = () => (rules.length ? `\n\nThe client's standing rules, learned from samples they sent back before. They apply to every design:\n${rules.map((x) => `- ${x}`).join("\n")}` : "");
type Before = { desktop: string | null; phone: string | null; html: string | null };
/** Every sample already built, loaded at the start of the run. */
let samples: Sample[] = [];
/** Briefs handed out during this run, so two samples built side by side can't pick the same look. */
const claims = new Map<number, { name: string; brief: Brief }>();
const claimedPhotos = new Set<string>();
const usedPhotos = () => new Set([...claimedPhotos, ...samples.flatMap((s) => s.print?.photos.map((p) => photoKey(p.url)) ?? [])]);

const briefLine = (d: Brief) =>
  `${d.brief} Type: ${d.display_font} with ${d.body_font}. Color: ${[d.palette.ground, d.palette.ink, d.palette.accent, ...d.palette.others].join(", ")} (${d.palette.why}). Signature: ${d.signature}`;

const BRIEF_PROMPT = `Write the design brief for this business's website before anyone designs it. You are the design lead; this client has turned down anything that felt like a template.

Decide from the business itself: what it really does, who its customers are and what they need in the first five seconds, how the place looks (logo, sign, vehicles, current site), and its town. A diner, a boat mechanic and a cleaning company are three different worlds.

- Palette from the trade and the business: its own logo or sign colors if it has them, otherwise the materials and colors of its work and place. Say where each comes from. Never cream with terracotta, never near-black with neon.
- Fonts: real Google Fonts with character that suit this business. Not Inter, Poppins, Montserrat, Playfair Display, Fraunces, Space Grotesk or DM Sans for headlines.
- Sections: an ordered list written for this business, each one saying what real content goes in it. The order is what THIS customer needs first.
- Signature: the one piece only this business could have, made from its real details.
- photo_searches: 4 to 6 short searches for Wikimedia Commons that would find real photos of this town or this trade at work ("Wildwood New Jersey street", "outboard motor repair"). Specific, no abstract ideas.

It must not resemble any sample already made, listed below: different headline font, clearly different main color, different hero and different section order.

Reply with only JSON:
{"brief": "one line: who it is for, what the site does first, and the look", "customers": "...", "display_font": "...", "body_font": "...", "palette": {"ground": "#rrggbb", "ink": "#rrggbb", "accent": "#rrggbb", "others": ["#rrggbb"], "why": "..."}, "hero": "...", "sections": ["..."], "signature": "...", "photo_searches": ["..."]}`;

function taken(self: number) {
  const out: { name: string; display: string; accent: string | null; line: string }[] = [];
  for (const s of samples) {
    if (s.id === self || claims.has(s.id) || !s.print) continue;
    const p = s.print;
    out.push({ name: s.name, display: p.display, accent: p.accent, line: `${p.display} headlines, main color ${p.accent ?? "none"}, backgrounds ${p.grounds.map((g) => g.hex).join(" ")}, hero photo ${p.hero.media} with ${p.hero.align} text, sections: ${p.blocks.map((k) => k.kind).join(", ")}` });
  }
  for (const [id, c] of claims)
    if (id !== self) out.push({ name: c.name, display: c.brief.display_font, accent: c.brief.palette.accent, line: `${briefLine(c.brief)} Hero: ${c.brief.hero} Sections: ${c.brief.sections.map((x) => x.slice(0, 60)).join(" / ")}` });
  return out;
}

const HEX = /^#[0-9a-f]{6}$/i;
let line: Promise<unknown> = Promise.resolve();
/** Briefs are written one at a time, because each has to know about the ones before it. */
function claimBrief(client: Anthropic, b: Business, r: Research, old: Before | null): Promise<Brief> {
  const next = line.then(() => writeBrief(client, b, r, old));
  line = next.catch(() => null);
  return next;
}

async function writeBrief(client: Anthropic, b: Business, r: Research, old: Before | null): Promise<Brief> {
  const others = taken(b.id);
  const content: Anthropic.ContentBlockParam[] = [...pictures(r), ...oldPictures(old)];
  content.push({
    type: "text",
    text: `${businessFacts(b, r)}\n\nSamples already made (stay well away from each):\n${others.map((o) => `- ${o.name}: ${o.line}`).join("\n") || "none yet"}${b.qa_notes ? `\n\nAn earlier design for this business was thrown out. Why: ${b.qa_notes}` : ""}${sentBack(b, old)}${rulesText()}\n\n${BRIEF_PROMPT}`,
  });
  const messages: Anthropic.MessageParam[] = [{ role: "user", content }];
  for (let i = 0; ; i++) {
    const msg = await client.messages.create({ model: MODEL, max_tokens: 6000, thinking: { type: "adaptive" }, messages });
    const text = msg.content.filter((c): c is Anthropic.TextBlock => c.type === "text").map((c) => c.text).join("");
    let d: Brief | null = null;
    const wrong: string[] = [];
    try {
      d = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? "") as Brief;
      if (!d.brief || !d.display_font || !d.body_font || !d.signature || !Array.isArray(d.sections) || d.sections.length < 3 || !Array.isArray(d.photo_searches)) wrong.push("fields are missing");
      if (![d.palette?.ground, d.palette?.ink, d.palette?.accent].every((c) => HEX.test(c ?? ""))) wrong.push("palette colors must be six-digit hex");
      d.palette.others = (d.palette.others ?? []).filter((c) => HEX.test(c));
    } catch {
      wrong.push("it wasn't valid JSON");
    }
    if (d && !wrong.length) {
      for (const o of others) wrong.push(...brandClash({ display: d.display_font, accent: d.palette.accent }, o).map((x) => `${x} as ${o.name}`));
      for (const [id, c] of claims) if (id !== b.id && sameOrder(d.sections.map(topic), c.brief.sections.map(topic)) >= 0.75) wrong.push(`same section order as ${c.name}`);
    }
    if (d && !wrong.length) {
      claims.set(b.id, { name: b.name, brief: d });
      return d;
    }
    if (i >= 2) throw new Error(`No usable design brief (${wrong.join("; ")})`);
    messages.push({ role: "assistant", content: text || "(no answer)" }, { role: "user", content: `That brief can't be used: ${wrong.join("; ")}. Write a new one. Only the JSON.` });
  }
}
const topic = (s: string) => s.toLowerCase().match(/menu|quote|review|hour|town|area|story|brand|season|question|work|project|service|visit|direction|call/)?.[0] ?? s.slice(0, 12).toLowerCase();

/** The redesign note, for the brief and the build. The note decides how much changes. */
function sentBack(b: Business, old: Before | null) {
  if (!b.redesign_note) return "";
  return `\n\nREDESIGN. The client looked at the last version and sent it back with this note, which comes before every other wish:\n"${b.redesign_note}"\nEvery point in it must be dealt with so plainly that they see it in the first five seconds. If the note is about one thing, keep what they didn't complain about and fix that thing properly. If it is about the whole look, start over with a different idea, fonts and colors.${b.design_brief ? `\nThe brief of the version they sent back: ${b.design_brief}` : ""}${old?.html ? "" : "\n(The old page itself is gone, so work from the note and the brief.)"}`;
}
function oldPictures(old: Before | null): Anthropic.ContentBlockParam[] {
  const out: Anthropic.ContentBlockParam[] = [];
  for (const [what, data] of [["desktop", old?.desktop], ["phone", old?.phone]] as const)
    if (data) out.push({ type: "text", text: `The version the client sent back, ${what}:` }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
  return out;
}

function pictures(r: Research): Anthropic.ContentBlockParam[] {
  const out: Anthropic.ContentBlockParam[] = [];
  const add = (label: string, data: string) =>
    out.push({ type: "text", text: label }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
  if (r.screenshot) add("Screenshot of their current homepage (desktop):", r.screenshot);
  r.photos.forEach((p, i) => p.b64 && add(`Google photo ${i + 1}:`, p.b64));
  return out;
}

// ---------- 3b. the build ----------

async function buildWithClaude(client: Anthropic, b: Business, r: Research, brief: Brief, photos: Photo[], old: Before | null) {
  const content = [...pictures(r), ...oldPictures(old)];
  for (const [i, p] of photos.entries()) {
    const b64 = await fetchB64(p.thumb);
    if (b64) content.push({ type: "text", text: `Town or trade photo ${i + 1} (${p.what}):` }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } });
  }
  content.push({
    type: "text",
    text: `The design brief:\n${JSON.stringify(brief, null, 1)}\n\nResearch on the business:\n\n${businessFacts(b, r)}\n\nTown and trade photos (credit if used):\n${photos.map((p, i) => `- photo ${i + 1}: ${p.url} (${p.what}; credit "${p.credit}", ${p.page})`).join("\n") || "none"}${sentBack(b, old)}${old?.html ? `\n\nThe page they sent back:\n${old.html}` : ""}${b.qa_notes ? `\n\nThe last design for this business failed the final check. Check your page for each of these problems before you answer, and repeat none of them:\n${b.qa_notes}` : ""}${rulesText()}\n\nFirst, search the web for "${b.name}" in ${b.city ?? "their town"}, NJ to learn what they're known for. Use only results that are clearly this business. Then design and write the website.`,
  });

  const messages: Anthropic.MessageParam[] = [{ role: "user", content }];
  let final: Anthropic.Message | null = null;
  for (let turn = 0; turn < 5; turn++) {
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      thinking: { type: "adaptive" },
      output_config: { effort: "high" },
      system: SYSTEM,
      tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 6 }],
      messages,
    });
    final = await stream.finalMessage();
    if (final.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: final.content });
  }
  if (!final) throw new Error("No response");
  if (final.stop_reason === "refusal") throw new Error("Claude declined to build this one");
  if (final.stop_reason === "max_tokens") throw new Error("Response ran out of room before the page was finished");

  const text = final.content.filter((c): c is Anthropic.TextBlock => c.type === "text").map((c) => c.text).join("");
  // A stray comment or code fence around a finished page isn't a reason to throw the page away.
  const html = (text.match(/<homepage>\s*([\s\S]*?)\s*<\/homepage>/)?.[1] ?? "").replace(/^[\s\S]*?(?=<!DOCTYPE html>)/i, "").replace(/(<\/html>)[\s\S]*$/i, "$1").trim();
  const notes = text.match(/<notes>\s*([\s\S]*?)\s*<\/notes>/)?.[1]?.trim() ?? "";
  const supplied = [...photos.map((p) => p.url), ...r.photos.map((p) => p.url), ...r.siteImages.map((i) => i.url), ...(r.logo ? [r.logo] : []), ...(old?.html ? imagesIn(old.html) : [])];
  const problem = checkHtml(html, b, supplied);
  if (problem) throw new Error(problem);
  log(`  tokens: in ${final.usage.input_tokens}, out ${final.usage.output_tokens}`);
  await reportUse(html, photos);
  return { html, notes };
}

/** Image addresses in a page: <img>, srcset and CSS backgrounds. */
const imagesIn = (html: string) =>
  [...html.matchAll(/<(?:img|source)\b[^>]*?\ssrc=["'](https?:[^"']+)["']/gi), ...html.matchAll(/url\(\s*["']?(https?:[^"')]+)["']?\s*\)/gi)].map((m) => m[1].replace(/&amp;/g, "&"));

function checkHtml(html: string, b: Business, supplied: string[]): string | null {
  if (!/^<!DOCTYPE html>/i.test(html)) return "Page didn't start with <!DOCTYPE html>";
  if (!/<\/html>\s*$/i.test(html)) return "Page was cut off";
  if (html.length < 6000) return "Page was too short";
  if (!/<style/i.test(html)) return "Page has no styling";
  if (!/name=["']viewport["']/i.test(html)) return "Page is missing the mobile viewport tag";
  const trade = wrongTrade(textOf(html), b);
  if (trade) return `Page has another trade's content (${trade})`;
  // /api/photo addresses differ only in what follows the "?", so those are compared whole.
  const key = (u: string) => (u.includes("/api/photo") ? u.replace(/&w=\d+/, "") : photoKey(u));
  const ok = new Set(supplied.map(key));
  const stray = imagesIn(html).find((u) => !ok.has(key(u)));
  return stray ? `Page used a photo that wasn't supplied (${stray.slice(0, 120)})` : null;
}

async function buildSites(browser: Browser, rows: Business[]) {
  if (!process.env.ANTHROPIC_API_KEY) {
    log("ANTHROPIC_API_KEY isn't set, so no homepages can be built.");
    return;
  }
  const client = new Anthropic();
  if (rows.length) log(`Homepages to build: ${rows.length}`);
  // Two at a time keeps a batch of six to about ten minutes.
  const queue = [...rows];
  const worker = async () => {
    for (let b = queue.shift(); b; b = queue.shift()) await buildOne(browser, client, b);
  };
  await Promise.all([worker(), worker()]);
}

async function buildOne(browser: Browser, client: Anthropic, b: Business) {
  const t0 = Date.now();
  log(`Building ${b.name} (#${b.id})`);
  try {
    const r = await research(browser, b);
    const old = b.redesign_note ? await api<Before>("GET", `?before=${b.id}`) : null;
    const brief = await claimBrief(client, b, r, old);
    log(`  ${b.name}: ${brief.brief}`);
    const photos = await findPhotos(brief.photo_searches, usedPhotos());
    for (const p of photos) claimedPhotos.add(photoKey(p.url));
    const { html, notes } = await buildWithClaude(client, b, r, brief, photos, old);
    await api("POST", "", { type: "built", id: b.id, html, notes, brief: briefLine(brief) });
    if (process.env.OUT_DIR) {
      fs.mkdirSync(process.env.OUT_DIR, { recursive: true });
      fs.writeFileSync(path.join(process.env.OUT_DIR, `${b.slug}.html`), html);
      fs.writeFileSync(path.join(process.env.OUT_DIR, `${b.slug}.notes.txt`), notes);
    }
    log(`  ✓ ${b.name} in ${Math.round((Date.now() - t0) / 1000)}s`);
  } catch (e) {
    const msg =
      e instanceof Anthropic.AuthenticationError
        ? "The Anthropic API key in GitHub isn't valid"
        : e instanceof Anthropic.APIError && /credit|billing/i.test(e.message)
          ? "The Anthropic account is out of credit (add some under Billing)"
          : e instanceof Anthropic.APIError
            ? `API error ${e.status}: ${e.message}`
            : (e as Error).message;
    // A bad or unfunded API key isn't this lead's fault, so it doesn't count toward giving up.
    const keyProblem = e instanceof Anthropic.APIError && [401, 402, 403].includes(e.status ?? 0);
    claims.delete(b.id);
    const attempts = (b.build_attempts ?? 0) + (keyProblem ? 0 : 1);
    log(`  ✕ ${b.name}: ${msg}`);
    await api("POST", "", { type: "failed", id: b.id, attempts, error: msg }).catch((e2) =>
      log(`  (couldn't record the failure: ${(e2 as Error).message})`),
    );
  }
}


// ---------- 3. quality check ----------

const MAX_FIXES = Number(process.env.MAX_FIXES ?? 2);

/** Sends a design that failed the check back to the designer with the exact problems and what the checker saw. */
async function fixWithClaude(client: Anthropic, b: Business, html: string, notes: string, d: Capture, m: Capture) {
  const img = (data: string): Anthropic.ImageBlockParam => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    thinking: { type: "adaptive" },
    output_config: { effort: "high" },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "Your sample, desktop, top to bottom in pieces:" }, ...d.parts.map(img),
          { type: "text", text: "Your sample, phone, top to bottom in pieces:" }, ...m.parts.map(img),
          {
            type: "text",
            text: `This sample for ${b.name} (${b.category ?? "local business"}, ${b.city ?? ""} NJ) did not pass the final quality check:\n\n${notes}\n\nIts design brief: ${samples.find((s) => s.id === b.id)?.brief ?? b.design_brief ?? "see the page"}${b.redesign_note ? `\n\nThis version is a redesign the client asked for. Their note, which must be plainly followed: "${b.redesign_note}"` : ""}${rulesText()}\n\nFix every problem at its cause and look for others like it. If it looks like another sample, change the layout, section order or colors for real, not by a shade. Keep what already works. Add no new facts, prices, claims or image addresses. Answer in the required output format with the complete corrected HTML document.\n\nThe current HTML:\n\n${html}`,
          },
        ],
      },
    ],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal" || msg.stop_reason === "max_tokens") throw new Error(`fix stopped early (${msg.stop_reason})`);
  const text = msg.content.filter((c): c is Anthropic.TextBlock => c.type === "text").map((c) => c.text).join("");
  const fixed = text.match(/<homepage>\s*([\s\S]*?)\s*<\/homepage>/)?.[1]?.trim() ?? "";
  const problem = checkHtml(fixed, b, imagesIn(html));
  if (problem) throw new Error(problem);
  return fixed;
}

async function qualityCheck(browser: Browser, rows: Business[]) {
  if (!rows?.length) return;
  if (!process.env.ANTHROPIC_API_KEY) {
    log("ANTHROPIC_API_KEY isn't set, so samples can't be quality-checked.");
    return;
  }
  const client = new Anthropic();
  log(`Samples to quality-check: ${rows.length}`);
  const refs = new Map<string, Reference>();
  for (const b of rows) {
    try {
      const kind = kindOfReference(b);
      const old = b.redesign_note ? await api<Before>("GET", `?before=${b.id}`) : null;
      if (!refs.has(kind)) refs.set(kind, await openReference(browser, kind));
      const url = `${APP_URL}/p/${b.slug}?src=qa`;
      let { html } = await capture(browser, url, false);
      for (let fixes = 0; ; fixes++) {
        // Asked for each time: samples checked earlier in this run count too.
        samples = (await api<{ samples: Sample[] }>("GET", "?prints=1")).samples;
        const others: Other[] = samples.flatMap((s) => (s.print && s.id !== b.id ? [{ id: s.id, name: s.name, print: s.print }] : []));
        const v = await judge(browser, client, MODEL, html, b, b.design_brief, others, refs.get(kind)!, APP_URL, b.redesign_note ? { note: b.redesign_note, desktop: old?.desktop ?? null, phone: old?.phone ?? null } : null, rules);
        // Previews for the Monday brief.
        await saveShot(b.id, "sample_desktop", v.desktop.view);
        await saveShot(b.id, "sample_mobile", v.phone.view);
        log(`  ${v.pass ? "✓ PASSED" : "✕"} ${b.name}: ${v.notes}`);
        if (process.env.OUT_DIR) {
          fs.mkdirSync(process.env.OUT_DIR, { recursive: true });
          for (const [k, c] of [["desktop", v.desktop], ["phone", v.phone]] as const)
            fs.writeFileSync(path.join(process.env.OUT_DIR, `${b.slug}.check${fixes + 1}.${k}.jpg`), Buffer.from(c.full, "base64"));
        }
        if (!v.pass && fixes < MAX_FIXES) {
          const fixed = await fixWithClaude(client, b, html, v.notes, v.desktop, v.phone).catch((e) => {
            log(`  (couldn't fix it: ${(e as Error).message})`);
            return null;
          });
          if (fixed) {
            await api("POST", "", { type: "revised", id: b.id, html: fixed, notes: v.notes });
            html = fixed;
            log(`  ↻ ${b.name}: fixed what the check found, checking again`);
            continue;
          }
        }
        await api("POST", "", { type: "qa", id: b.id, pass: v.pass, notes: v.notes, score: v.score, print: v.print, changed: v.changed });
        break;
      }
    } catch (e) {
      log(`  ? ${b.name}: quality check didn't finish (${(e as Error).message}); will retry next run`);
    }
  }
}

// ---------- main ----------

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  if (!CRON_SECRET) throw new Error("CRON_SECRET isn't set");
  if (process.env.REBUILD_HELD) log(`Held-back samples queued again: ${JSON.stringify(await api("POST", "", { type: "requeue_held" }))}`);
  // Samples are handled differently since version 2, so never build or check against an older app.
  const now = await api<{ api?: number; samples?: Sample[]; rules?: string[] }>("GET", "?prints=1");
  const ready = now.api === 2;
  if (!ready) log("The live app is still the old version, so no samples are built or checked this run.");
  samples = now.samples ?? [];
  rules = now.rules ?? [];
  if (rules.length) log(`Standing design rules from redesign notes: ${rules.length}`);
  const jobs = await api<Jobs>("GET", `?limit=${BUILD_LIMIT}${ONLY_ID ? `&only=${ONLY_ID}` : ""}`);
  try {
    if (!process.env.SKIP_SHOTS) await takeScreenshots(browser, jobs.shots);
    if (!process.env.SKIP_EMAILS) await findEmails(browser, jobs.emails ?? []);
    if (ready && !process.env.SKIP_BUILDS) await buildSites(browser, jobs.builds);
    if (ready) await qualityCheck(browser, (await api<Jobs>("GET", `?limit=0${ONLY_ID ? `&only=${ONLY_ID}` : ""}`)).qa);
  } finally {
    await browser.close();
  }
  log("Done.");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
