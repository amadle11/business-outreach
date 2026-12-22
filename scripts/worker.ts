/**
 * Background worker, run by GitHub Actions (it needs a real browser and can take minutes, which Netlify can't do).
 *
 * 1. Screenshots: for every recommended "outdated site" lead, saves what their current site looks like on a
 *    computer and on a phone, so the Review page can show it.
 * 2. Builds: for every approved lead waiting in "Being built", researches the business (their current site,
 *    Google listing, reviews, photos, the web) and has Claude design a custom homepage. It's saved on the lead
 *    and the lead moves to "Ready to send".
 *
 * 3. Quality check: every built sample is opened on a computer and a phone, checked for broken layout and
 *    images, and reviewed by Claude against the reference sample (Walt's). A custom design that fails gets up to two
 *    fixes from the checker's notes, then falls back to the standard design; if that fails too, it's held back.
 *
 * Env: APP_URL, CRON_SECRET, ANTHROPIC_API_KEY, CHROME_PATH (path to Chrome). It reaches the database only through the app.
 * Optional UNSPLASH_ACCESS_KEY: adds on-theme stock photos for atmosphere; without it only the business's own photos are used.
 * Optional: TRADE_AUDIT=1 (check every built sample for another trade's content; a failure goes back through the
 * quality check's fix path), SKIP_EMAILS=1, REBUILD_HELD=1 (try held-back samples again), ONLY_ID (one lead), BUILD_LIMIT (default 6), SKIP_SHOTS=1, SKIP_BUILDS=1, OUT_DIR (also writes the HTML there).
 */
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { parseJson, type Business, type Review } from "../lib/types";
import { hasStock, kindOf, stockPhotos as curatedStock } from "../lib/stock";
import { capture, type Capture } from "../lib/capture";
import { bestEmail, contactLinks, extractEmails, looksHacked, onSharedSite } from "../lib/audit";
import { textOf, wrongTrade } from "../lib/trade";

const APP_URL = (process.env.APP_URL || "https://anthony-builds.netlify.app").replace(/\/$/, "");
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
  stock: Stock[]; // Unsplash photos that fit the business type (only when UNSPLASH_ACCESS_KEY is set)
};
type Stock = { url: string; alt: string; by: string; profile: string; download: string };

/** Fetches a few on-theme Unsplash photos. Returns [] without a key or on any error. */
async function stockPhotos(b: Business): Promise<Stock[]> {
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) {
    // No API key: fall back to the hand-picked Unsplash set for this kind of business, if there is one that really fits.
    const trade = kindOf(b.category, b.profile, b.name);
    if (!hasStock(trade)) return [];
    return curatedStock(trade).map((u) => ({
      url: u(1600),
      alt: `${(b.category || "local business").toLowerCase()} stock photo`,
      by: "Unsplash",
      profile: "https://unsplash.com/?utm_source=anthony_builds&utm_medium=referral",
      download: "",
    }));
  }
  const kind = (b.category || b.primary_type || "local business").replace(/_/g, " ");
  const out: Stock[] = [];
  for (const q of [kind, `${kind} interior`]) {
    try {
      const r = await fetch(
        `https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=6&orientation=landscape&content_filter=high`,
        { headers: { Authorization: `Client-ID ${key}`, "Accept-Version": "v1" }, signal: AbortSignal.timeout(15000) },
      );
      if (!r.ok) {
        log(`  (Unsplash: HTTP ${r.status})`);
        break;
      }
      const j = (await r.json()) as {
        results: { urls: { raw: string }; alt_description: string | null; user: { name: string; links: { html: string } }; links: { download_location: string } }[];
      };
      for (const x of j.results) {
        if (out.some((o) => o.download === x.links.download_location)) continue;
        out.push({
          url: `${x.urls.raw}&w=1600&q=80&auto=format&fit=crop`,
          alt: x.alt_description || q,
          by: x.user.name,
          profile: `${x.user.links.html}?utm_source=anthony_builds&utm_medium=referral`,
          download: x.links.download_location,
        });
      }
    } catch {
      break;
    }
  }
  return out.slice(0, 10);
}

/** Unsplash asks apps to report when a photo is actually used. */
async function reportStockUse(html: string, stock: Stock[]) {
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) return;
  for (const p of stock) {
    if (!html.includes(p.url.split("?")[0])) continue;
    await fetch(p.download, { headers: { Authorization: `Client-ID ${key}` } }).catch(() => {});
  }
}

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
  const out: Research = { pages: [], siteImages: [], colors: [], logo: null, screenshot: null, photos: [], stock: await stockPhotos(b) };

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

const SYSTEM = `You are a senior web designer and front-end developer at a small studio. You build websites for local businesses that make them look like the obvious premium choice in their area: confident typography, generous spacing, strong photography, a call to action that is always within reach, and flawless on phones. The owner should say they have never seen a site like this in their industry.

You are making a free sample website for a real business, to show the owner what their site could look like. The owner will judge it on two things: does it look professional, and is it accurate about THEIR business. A single made-up detail (a fake award, a wrong year, an invented menu item or price, a made-up staff name) ruins the pitch, so accuracy beats completeness.

Accuracy rules:
- Use only facts found in the research provided or in your web searches about this exact business (same name AND same town). If a search result might be a different business, don't use it.
- Never invent prices, menu items, services, years in business, awards, staff names, certifications, or statistics. Leave a section out rather than fill it with guesses. Generic, true-for-any-business copy ("Fresh, made to order" for a pizzeria) is fine in small doses; specific claims must be sourced.
- Reviews: quote only real reviews provided below, word for word (you may trim with an ellipsis), with the reviewer's first name and last initial.
- Phone, address and hours must match the Google listing exactly.
- Every word must be about THIS business and its own trade. Never mention another business, and never use another trade's copy (a cleaning company's site never says "Need a plumber?"). If a web search turns up a different business, ignore it entirely.
- Photos must show this trade. Stock photos of a different trade (plumbing pictures on an electrician's or a cleaner's site) are noticed at once. If nothing supplied fits, leave stock out and let type, color and their own photos carry the page.

Before you build:
1. Use your web searches to look at what the best websites in this business's niche do well (the leading brands in the trade, not local competitors), and what this business is actually known for.
2. Decide a design direction and write it as the first line of your notes: the type pairing, the palette (one strong accent), the layout idea, the motion plan, and the one signature section that only this business could have.

Design rules:
- Typography does the heavy lifting. One display face with real character set big and confident (near-viewport scale in the hero), one clean text face. Tight, deliberate type scale.
- One strong accent color, used with discipline: the call buttons, one or two full-width bands, a word or two in the headlines. No rainbow gradients, no clip art, no cheesy stock photos.
- Every section earns its place and is unique to this business. Include at least one signature section built from their real details that a template couldn't have: for example an interactive order builder from the choices on their real menu (rolls, sizes, toppings) that ends in a Call button, their real specials printed like an order ticket, the towns they deliver to, the services they really list laid out as a ruled price-free menu. Never pad with generic sections.
- The call to action is always within reach: Call in the sticky nav, a sticky bottom bar on phones, and a call button in or right after every major section.
- Final test before you answer: if any part of it looks like a template a freelancer would charge 300 dollars for, redo that part.
- Design it the way a good independent web designer would for this one business, not the way a template or an AI would. Owners have seen generic AI sites and reject them on sight. Avoid these tells completely: a cream/beige background with a serif headline and a terracotta accent; a dark page with one neon accent; content chopped into rows of identical rounded cards with the same soft shadow; gradient blobs, glassmorphism and decorative glows; ALL-CAPS tracked-out labels above every heading; arrows appended to every link; count-up numbers and cursor spotlights.
- Instead: let real photography and the business's own details lead. Pick a look from the business's world (a pizzeria's red-and-white sign, a marina's navy and brass, a salon's calm editorial feel) with one or two characterful Google Fonts used confidently, a 4-5 color palette, and a layout with real hierarchy (a big full-bleed photo hero, an asymmetric split, or the phone number as the headline for trades). Spend boldness in one place and keep the rest quiet: clean type scale, consistent spacing, generous but not empty sections, sharp hover and :active press feedback on buttons and links.
- Borrow from how real, well-designed brands in the same trade build their sites (studied from their actual design systems), adapting the idea, never copying a brand:
  - Restaurants, pizzerias, delis, diners: the name set at near-viewport scale over or beside the best food photo; hours stated in plain words in one strip ("Open 11 AM to 9 PM, closed Sundays"); menu highlights or offerings shown like a printed menu (a ruled list with 1px hairlines between rows), not cards; one strong accent used as a full-width band or two (the open-hours strip, the closing call to action), not sprinkled on every element; flat surfaces with 0-6px corners and hairline rules instead of shadows.
  - Cafés, bakeries, coffee: photo of the product as the hero; a characterful serif (often italic) for names and headlines paired with a plain sans for everything else; near-white or near-black canvas with color coming from the photos; small pill-shaped labels for prices or tags only if the prices are sourced.
  - Salons, barbers, boutiques, pet groomers: an editorial lookbook feel. Big photos, a near-monochrome interface so the photos carry the color, one display face with a neutral sans, crisp outlined secondary buttons, roomy 80-100px gaps between sections.
  - Trades (plumbing, HVAC, electric, auto, landscaping, cleaning, marine): the phone number is the headline and the accent color is reserved for it and the call buttons; a short ruled list of real services; bookend the page with the same dark band in the hero and the closing call to action.
  - Every page ends with a closing call-to-action band before the footer: a short line in the display face, the phone number large enough to tap with a thumb, and the address linking to directions.
- Deliver one complete HTML file with no build step:
  - Plain CSS in a <style> tag (or Tailwind via <script src="https://cdn.tailwindcss.com"></script> if you prefer), Google Fonts via <link>. Inline SVG for the few icons you need (phone, map pin); no icon fonts.
  - Motion everywhere it earns its place, with GSAP and ScrollTrigger: <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js"></script> and <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/ScrollTrigger.min.js"></script>. A hero entrance that lands in the first second (the headline rising line by line from behind a mask, the hero photo settling in), scroll reveals as sections arrive (set up each page's reveals when that page is first shown, since hidden pages have no size), a short page-change transition, and hover and press states that feel alive (a color sweep across menu rows, a slight lift on cards, buttons that press in). Animate only transform and opacity (or clip-path) so it holds 60fps. One gentle loop at most (a slowly turning badge or a delivery-towns ticker), never more.
  - Smooth scrolling on computers with Lenis: <script src="https://unpkg.com/lenis@1/dist/lenis.min.js"></script>, only when (pointer: fine), driven by gsap.ticker (gsap.ticker.add(t => lenis.raf(t*1000))).
  - Robustness: every library is optional. Guard each use (if (window.gsap) …, if (window.Lenis) …). Content must be fully visible with no JS: only hide things for animation after JS adds a class to <html>, and remove that class on a 2.5s timeout if GSAP never loaded. If matchMedia('(prefers-reduced-motion: reduce)') matches, skip all animation and Lenis.
  - Phones should feel like a native app: 100dvh hero sizing, env(safe-area-inset-*) padding on the sticky call bar, -webkit-tap-highlight-color: transparent, no hover-only interactions, momentum-friendly layout, 16px+ body text.
- If the business has an established brand (logo, colors) on their current site, respect it: reuse their logo image and build the palette around their colors, executed far better. Otherwise pick a palette and type pairing that fits the industry and neighborhood.
- It's a full small website, not a one-page homepage. Four pages, each complete and worth opening on its own:
  - Home: a hero with the name, a one-line promise, and a "Call" button plus one secondary action; a quick facts strip (hours today, rating, address); a preview of what they offer that links to the next page; a few real reviews; hours + location; a closing call to action.
  - Menu (food) or Services (everyone else): what they offer, grouped and well laid out with photos. Only list items, prices or services you found in your research; if you couldn't confirm specifics, present the general kinds of things a business like this offers (true for any of them, no prices) and make "Call to order" or "Call to book" the main action.
  - About: their story and what they're known for, only from sourced facts (a sourced founding year, owner name or specialty is great; never invent one). Add what makes visiting them good, a photo gallery, and more real reviews.
  - Visit (or Contact): today's open/closed status, the full week of hours with today highlighted, address with a Google Maps embed (<iframe src="https://www.google.com/maps?q=URL-ENCODED-NAME-AND-ADDRESS&output=embed">), call and directions buttons, and a short FAQ answered only from the facts you have (hours, where, how to order or book, parking only if sourced).
  - Every page shares one sticky top navigation (the business name, links to all four pages with the current one marked, and a Call button; on phones a menu button that opens a full-screen sheet with large links), the closing call-to-action band, and a real footer (name, address, phone, today's hours, page links).
- How the pages work, in one HTML file: wrap each page in <main data-page="home"> (then "menu" or "services", "about", "visit"). Navigation links carry data-go="menu" etc. with href="#menu". A small script shows only the current page, marks the nav link with aria-current="page", scrolls to the top, and runs a short page-change transition (the new page's heading and first image easing in, about 0.5s, skipped when reduced motion is preferred). The page is shown inside an iframe built with srcdoc, where plain #hash links break, so the script must intercept every click on [data-go] and on a[href^="#"] with preventDefault and switch pages or scroll in JavaScript; don't rely on location.hash or history. Home is the page shown first. Without JavaScript all four pages simply show stacked, so nothing is ever hidden for good.
- Mobile first: test your CSS mentally at 375px wide. Add a sticky bottom "Call" bar on phones. Tap targets at least 44px. No horizontal scrolling. Include <meta name="viewport" content="width=device-width, initial-scale=1">.
- Every link that leaves the site (tel:, maps, social, ordering) must have target="_top" (the site is shown inside a frame). Links between pages and within a page are handled by your script as described above.
- No contact forms, no newsletter signups, no cookie banners, no "lorem ipsum", no placeholder text, no "[insert X]". No mention of the studio, of AI, or that this is a sample (that note is added separately).
- Don't link to pages outside the four you build. Linking to their real existing online ordering or booking page (if you found one) is good.
- Accessibility: semantic landmarks, alt text, sufficient color contrast.

Output format, exactly:
<notes>
First line: "Direction:" followed by your design direction in one sentence. Then 4-8 short lines for the person pitching this business: the main sources you used, any facts you chose to leave out because you couldn't confirm them, and anything they should double-check.
</notes>
<homepage>
<!DOCTYPE html>
...the complete HTML document with all four pages...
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
  if (r.stock.length)
    lines.push(
      `\nUnsplash stock photos (atmosphere only, credit if used):\n` +
        r.stock.map((p) => `- ${p.url} ("${p.alt}", by ${p.by}, photographer link ${p.profile})`).join("\n"),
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

async function buildWithClaude(client: Anthropic, b: Business, r: Research) {
  const content: Anthropic.ContentBlockParam[] = [];
  if (r.screenshot) {
    content.push({ type: "text", text: "Screenshot of their current homepage (desktop):" });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: r.screenshot } });
  }
  r.photos.forEach((p, i) => {
    if (!p.b64) return;
    content.push({ type: "text", text: `Google photo ${i + 1}:` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.b64 } });
  });
  content.push({
    type: "text",
    text: `Research on the business:\n\n${businessFacts(b, r)}\n\nFirst, run a few web searches about "${b.name}" in ${b.city ?? "their town"}, NJ to learn what they're known for (their story, specialties, menu or services, ordering/booking links, press). Only use results that are clearly this business. Then design and write the website.`,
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

  const text = final.content
    .filter((c): c is Anthropic.TextBlock => c.type === "text")
    .map((c) => c.text)
    .join("");
  const html = text.match(/<homepage>\s*([\s\S]*?)\s*<\/homepage>/)?.[1]?.trim() ?? "";
  const notes = text.match(/<notes>\s*([\s\S]*?)\s*<\/notes>/)?.[1]?.trim() ?? "";
  const problem = checkHtml(html, b, r.stock);
  if (problem) throw new Error(problem);
  log(`  tokens: in ${final.usage.input_tokens}, out ${final.usage.output_tokens}`);
  await reportStockUse(html, r.stock);
  return { html, notes };
}

function checkHtml(html: string, b: Business, stock: Stock[]): string | null {
  if (!/^<!DOCTYPE html>/i.test(html)) return "Page didn't start with <!DOCTYPE html>";
  if (!/<\/html>\s*$/i.test(html)) return "Page was cut off";
  if (html.length < 6000) return "Page was too short";
  if (!/cdn\.tailwindcss\.com|<style/i.test(html)) return "Page has no styling";
  if (!/name=["']viewport["']/i.test(html)) return "Page is missing the mobile viewport tag";
  if (!/data-page=["']home["']/i.test(html) || (html.match(/data-page=["'][a-z]+["']/gi) ?? []).length < 3) return "Site came back without its separate pages";
  const words = b.name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3);
  if (words.length && !words.some((w) => html.toLowerCase().includes(w))) return "Page doesn't mention the business name";
  if (/lorem ipsum|\[insert|placeholder\.com|pexels\.com|source\.unsplash\.com/i.test(html)) return "Page has placeholder content";
  const trade = wrongTrade(textOf(html), b);
  if (trade) return `Page has another trade's content (${trade})`;
  const allowed = new Set(stock.map((p) => p.url.split("?")[0]));
  for (const m of html.matchAll(/https:\/\/images\.unsplash\.com\/[^"'\s)?]+/g))
    if (!allowed.has(m[0])) return "Page used a stock photo that wasn't supplied";
  return null;
}

async function buildSites(browser: Browser, rows: Business[]) {
  if (!process.env.ANTHROPIC_API_KEY) {
    log("ANTHROPIC_API_KEY isn't set, so no homepages can be built.");
    return;
  }
  const client = new Anthropic();
  log(`Homepages to build: ${rows.length}`);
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
    const { html, notes } = await buildWithClaude(client, b, r);
    await api("POST", "", { type: "built", id: b.id, html, notes });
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
    const attempts = (b.build_attempts ?? 0) + (keyProblem ? 0 : 1);
    log(`  ✕ ${b.name}: ${msg}`);
    await api("POST", "", { type: "failed", id: b.id, attempts, error: msg }).catch((e2) =>
      log(`  (couldn't record the failure: ${(e2 as Error).message})`),
    );
  }
}


// ---------- 3. quality check ----------

const REFERENCE_SLUG = process.env.REFERENCE_SLUG || "walts-original-primo-pizza-ar9xi";

const QA_PROMPT = `You are the final quality check before a sample homepage is emailed to a real local business as a sales pitch.
The first two images are the REFERENCE sample (the quality bar the owner approved): desktop, then phone.
The next two images are the CANDIDATE sample for a different business: full desktop page, then full phone page.

Pass the candidate only if a professional web designer would be proud to send it, at the same level as the reference:
- Looks like a real, finished, custom website for this business. Nothing templated, generic or AI-looking.
- Clean typography, consistent spacing, nothing overlapping, cut off, misaligned or oddly empty.
- Photos load, fit the business, and are not stretched, blurry, repeated awkwardly or mismatched.
- Works on the phone: readable text, nothing too wide, buttons easy to tap.
- Copy reads naturally, with no placeholder text, wrong business details or broken characters.
Animations may be mid-way in a screenshot; don't penalize that.

Reply with only JSON: {"score": 1-10, "pass": true|false, "problems": ["short plain-English problem", ...], "summary": "one sentence"}
Pass means score 8 or higher and no problem that a business owner would notice.`;

async function reviewWithClaude(client: Anthropic, ref: { d: Capture; m: Capture }, d: Capture, m: Capture) {
  const img = (data: string): Anthropic.ImageBlockParam => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: 4000,
    thinking: { type: "adaptive" },
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "Reference, desktop:" }, img(ref.d.view),
          { type: "text", text: "Reference, phone:" }, img(ref.m.view),
          { type: "text", text: "Candidate, desktop (full page):" }, img(d.full),
          { type: "text", text: "Candidate, phone (full page):" }, img(m.full),
          { type: "text", text: QA_PROMPT },
        ],
      },
    ],
  });
  const text = msg.content.filter((c): c is Anthropic.TextBlock => c.type === "text").map((c) => c.text).join("");
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error("Quality review gave no answer");
  const r = JSON.parse(json) as { score: number; pass: boolean; problems?: string[]; summary?: string };
  return { pass: !!r.pass && Number(r.score) >= 8, score: Number(r.score) || 0, problems: r.problems ?? [], summary: r.summary ?? "" };
}

const MAX_FIXES = 2;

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
          { type: "text", text: "Your sample, desktop (home page, full length):" }, img(d.full),
          { type: "text", text: "Your sample, phone (home page, full length):" }, img(m.full),
          {
            type: "text",
            text: `This sample for ${b.name} (${b.category ?? "local business"}, ${b.city ?? ""} NJ) did not pass the final quality check:\n\n${notes}\n\nFix every problem at its cause and look for others like it on all four pages. Keep the design direction, the four pages and everything that already works. Add no new facts, prices, claims or image addresses: use only what is already in the page. Answer in the required output format with the complete corrected HTML document.\n\nThe current HTML:\n\n${html}`,
          },
        ],
      },
    ],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal" || msg.stop_reason === "max_tokens") throw new Error(`fix stopped early (${msg.stop_reason})`);
  const text = msg.content.filter((c): c is Anthropic.TextBlock => c.type === "text").map((c) => c.text).join("");
  const fixed = text.match(/<homepage>\s*([\s\S]*?)\s*<\/homepage>/)?.[1]?.trim() ?? "";
  // Stock photos already in the page were checked when it was built; nothing new may appear.
  const had = [...html.matchAll(/https:\/\/images\.unsplash\.com\/[^"'\s)?]+/g)].map((x) => ({ url: x[0] }) as Stock);
  const problem = checkHtml(fixed, b, had);
  if (problem) throw new Error(problem);
  return fixed;
}

/** Every word a visitor can read on the sample, all of its pages (the standard design has four separate pages). */
async function sampleText(b: Business, customHtml: string | null): Promise<string> {
  if (customHtml) return textOf(customHtml);
  const parts: string[] = [];
  for (const seg of ["", "/services", "/menu", "/about", "/visit"]) {
    const r = await fetch(`${APP_URL}/p/${b.slug}${seg}?src=qa`, { signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (r?.ok) parts.push(textOf(await r.text()));
  }
  return parts.join(" ");
}

async function qualityCheck(browser: Browser, rows: Business[]) {
  if (!rows.length) return;
  if (!process.env.ANTHROPIC_API_KEY) {
    log("ANTHROPIC_API_KEY isn't set, so samples can't be quality-checked.");
    return;
  }
  const client = new Anthropic();
  log(`Samples to quality-check: ${rows.length}`);
  const refUrl = `${APP_URL}/p/${REFERENCE_SLUG}?src=qa`;
  const ref = { d: await capture(browser, refUrl, false), m: await capture(browser, refUrl, true) };
  for (const b of rows) {
    try {
      const url = `${APP_URL}/p/${b.slug}?src=qa`;
      for (let fixes = 0; ; fixes++) {
        const [d, m] = [await capture(browser, url, false), await capture(browser, url, true)];
        // Previews for your daily email.
        await saveShot(b.id, "sample_desktop", d.view);
        await saveShot(b.id, "sample_mobile", m.view);
        const hard = [...d.checks.map((c) => `computer: ${c}`), ...m.checks.map((c) => `phone: ${c}`)];
        // Another trade's words (plumbing copy on a cleaner's site) fail it outright, before the visual review.
        const trade = wrongTrade(await sampleText(b, d.html), b);
        if (trade) hard.push(trade);
        let pass = false;
        let notes = hard.join("; ");
        if (!hard.length) {
          const r = await reviewWithClaude(client, ref, d, m);
          pass = r.pass;
          notes = `Score ${r.score}/10. ${r.summary}${r.problems.length ? ` Problems: ${r.problems.join("; ")}` : ""}`;
        }
        log(`  ${pass ? "✓ PASSED" : "✕"} ${b.name}: ${notes}`);
        if (process.env.OUT_DIR) {
          fs.mkdirSync(process.env.OUT_DIR, { recursive: true });
          for (const [k, c] of [["desktop", d], ["phone", m]] as const)
            fs.writeFileSync(path.join(process.env.OUT_DIR, `${b.slug}.check${fixes + 1}.${k}.jpg`), Buffer.from(c.full, "base64"));
        }
        if (!pass && d.html && fixes < MAX_FIXES) {
          const fixed = await fixWithClaude(client, b, d.html, notes, d, m).catch((e) => {
            log(`  (couldn't fix it: ${(e as Error).message})`);
            return null;
          });
          if (fixed) {
            await api("POST", "", { type: "revised", id: b.id, html: fixed, notes });
            log(`  ↻ ${b.name}: fixed what the check found, checking again`);
            continue;
          }
        }
        await api("POST", "", { type: "qa", id: b.id, pass, notes });
        break;
      }
    } catch (e) {
      log(`  ? ${b.name}: quality check didn't finish (${(e as Error).message}); will retry next run`);
    }
  }
}

// ---------- 3b. trade audit of built samples ----------

/** Reads every built sample for another trade's words. Free (no AI calls); a sample that fails is sent back through the quality check. */
async function tradeAudit() {
  const ready = await api<Business[]>("GET", "?ready=1");
  log(`Trade check of ${ready.length} built samples`);
  for (const b of ready) {
    const r = await fetch(`${APP_URL}/p/${b.slug}?src=qa`, { signal: AbortSignal.timeout(30000) }).catch(() => null);
    const page = r?.ok ? await r.text() : "";
    // The custom design is in the page's frame as srcdoc (HTML-escaped).
    const src = page.match(/srcdoc="([\s\S]*?)"/i)?.[1];
    const custom = src ? src.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") : null;
    const text = await sampleText(b, custom);
    const wrong = wrongTrade(text, b);
    log(`  ${wrong ? "✕" : "✓"} ${b.name} (${custom ? "custom" : "standard"} design, ${text.length} characters read): ${wrong ?? "only its own trade"}`);
    if (wrong) await api("POST", "", { type: "qa", id: b.id, pass: false, notes: wrong });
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
  const jobs = await api<Jobs>("GET", `?limit=${BUILD_LIMIT}${ONLY_ID ? `&only=${ONLY_ID}` : ""}`);
  try {
    if (process.env.TRADE_AUDIT) await tradeAudit();
    if (!process.env.SKIP_SHOTS) await takeScreenshots(browser, jobs.shots);
    if (!process.env.SKIP_EMAILS) await findEmails(browser, jobs.emails ?? []);
    if (!process.env.SKIP_BUILDS) await buildSites(browser, jobs.builds);
    // Two rounds: a custom design that fails is swapped for the standard design, which is then checked too.
    for (let round = 0; round < 2; round++) {
      const next = await api<Jobs>("GET", `?limit=0${ONLY_ID ? `&only=${ONLY_ID}` : ""}`);
      if (!next.qa?.length) break;
      await qualityCheck(browser, next.qa);
    }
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
