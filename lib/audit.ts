/**
 * Website check for "outdated site" leads. Fetches the homepage (and a contact page if one is linked),
 * looks for signs the site is old, broken or hijacked, and pulls any email addresses it can find.
 *
 * Score: 0 = looks modern, 100 = very outdated / broken. Each issue is written in plain English so it
 * can be shown on the review screen and quoted in the pitch.
 */

export type Audit = {
  url: string;
  finalUrl: string | null;
  reachable: boolean;
  https: boolean;
  mobileFriendly: boolean | null;
  copyrightYear: number | null;
  tech: string[];
  emails: string[];
  issues: string[];
  score: number;
  /** True only when at least one problem a business owner would clearly agree is a problem was found. */
  major: boolean;
  /** Why the site was skipped without judging it (blocked us, chain location page, etc.). */
  skipped: string | null;
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const YEAR = new Date().getFullYear();

type Got = { ok: boolean; status: number; url: string; html: string } | null;
/** Set when the last get() failed because the domain doesn't exist at all (a real, dead website). */
let lastDnsFail = false;

export async function get(url: string, timeoutMs = 6000): Promise<Got> {
  lastDnsFail = false;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": UA, Accept: "text/html,*/*" },
    });
    const type = res.headers.get("content-type") || "";
    const html = type.includes("html") || type === "" ? (await res.text()).slice(0, 600_000) : "";
    return { ok: res.ok, status: res.status, url: res.url, html };
  } catch (e) {
    const code = (e as { cause?: { code?: string } })?.cause?.code;
    lastDnsFail = code === "ENOTFOUND";
    return null;
  }
}

/** Does this domain resolve to anything at all? (true = something answers, even an error page) */
export async function domainExists(url: string): Promise<{ exists: boolean; page: Got }> {
  const page = await get(url, 5000);
  return { exists: !!page || !lastDnsFail, page };
}

/** A location page of a chain (sportclips.com/us-nj-..., tonybeef.com/somers-point): not a local site to pitch. */
export function looksLikeChainPage(url: string) {
  try {
    const u = new URL(/^https?:\/\//.test(url) ? url : `http://${url}`);
    const path = u.pathname.replace(/\/+$/, "").toLowerCase();
    return path !== "" && !/^\/(index\.(php|html?|asp)|home|default\.aspx?)$/.test(path);
  } catch {
    return false;
  }
}

/** Cloudflare "email protection" hides addresses as hex; this reverses it. */
function decodeCfEmail(hex: string): string | null {
  try {
    const key = parseInt(hex.slice(0, 2), 16);
    let out = "";
    for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
    return out.includes("@") ? out : null;
  } catch {
    return null;
  }
}

const IGNORE_EMAIL = /(example\.|sentry|wixpress|godaddy|squarespace|domain\.com|yourdomain|email\.com$|\.png$|\.jpg$|\.gif$|\.webp$|@2x|u003e)/i;

/** Many sites write addresses as &#105;&#x6e;fo&#64;... (WordPress does it by default) to dodge spam bots. */
function decodeEntities(html: string) {
  const ch = (n: number) => (n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ");
  return html
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => ch(parseInt(h, 16)))
    .replace(/&#(\d{1,7});/g, (_, d) => ch(Number(d)))
    .replace(/&commat;/gi, "@")
    .replace(/&period;/gi, ".");
}

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * One address, cleaned: lower case, no "mailto:" or "mailto." in front (Dec 22: NJ Cleaning's was saved as
 * "mailto.info@..." and would have bounced), no stray punctuation or encoded spaces. Null when it isn't an address.
 */
export function cleanEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let e = safeDecode(String(raw)).trim().toLowerCase();
  e = e.replace(/^[\s<("'\[]+|[\s>)"'\].,;:]+$/g, "");
  // "http://mailto.info@shop.com" is a mistyped mailto link: the address is info@shop.com (Dec 22).
  e = e.replace(/^(?:https?:\/\/)?(?:mailto|e-?mail)(?:[:.]|%3a)+/, "");
  e = e.replace(/\?.*$/, "");
  return /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,10}$/.test(e) && !/^[._-]|\.\.|[._-]@/.test(e) ? e : null;
}

export function extractEmails(raw: string): string[] {
  const html = decodeEntities(raw);
  const found = new Set<string>();
  for (const m of html.matchAll(/mailto:([^"'?>\s]+)/gi)) found.add(safeDecode(m[1]).trim());
  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) {
    const e = decodeCfEmail(m[1]);
    if (e) found.add(e);
  }
  // The business details search engines read ({"@type":"LocalBusiness","email":"..."}).
  for (const m of html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi))
    for (const e of m[1].matchAll(/"email"\s*:\s*"(?:mailto:)?([^"\s]+)"/gi)) found.add(e[1]);
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  for (const m of text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,10}/gi)) found.add(m[0]);
  // "info [at] shop [dot] com"
  for (const m of text.matchAll(/([A-Z0-9._%+-]+)\s*[[(]\s*at\s*[\])]\s*([A-Z0-9-]+)(?:\s*[[(]\s*dot\s*[\])]\s*|\.)([A-Z]{2,10})\b/gi))
    found.add(`${m[1]}@${m[2]}.${m[3]}`);
  return [...new Set([...found].map(cleanEmail).filter((e): e is string => !!e && !IGNORE_EMAIL.test(e)))];
}

const emailHost = (u: string) => new URL(/^https?:/i.test(u) ? u : `http://${u}`).host.replace(/^www\./, "");
/** Addresses that belong to whoever built or hosts the site, not the business. */
const NOT_THEIRS = /(web|design|media|digital|seo|marketing|studio|hosting|agency|creative|wix|godaddy|squarespace|wordpress|weebly|yelp|facebook|google)/i;

const MAILBOX = /^(gmail|googlemail|yahoo|ymail|aol|outlook|hotmail|live|msn|icloud|me|mac|comcast|verizon|att|sbcglobal|optonline|optimum|earthlink|protonmail|proton|zoho|cox|charter|spectrum|rcn|netzero|juno)\./i;

/**
 * Whose address is it? "own" (their website's domain), "mailbox" (Gmail, AOL, Verizon...), "named" (a domain with a
 * word from their name in it, like awirewiz.com for Wire Wiz), or "other": another business's domain, picked up from
 * an ad, a partner or a footer link (Dec 22: a diner's sample was headed for a wine store's address).
 */
export function emailOwner(email: string, b: { name: string; listed_website?: string | null }): "own" | "mailbox" | "named" | "other" {
  const dom = (email.split("@")[1] || "").toLowerCase();
  if (b.listed_website) {
    try {
      const host = emailHost(b.listed_website);
      if (host === dom || host.endsWith("." + dom) || dom.endsWith("." + host)) return "own";
    } catch {}
  }
  if (MAILBOX.test(dom)) return "mailbox";
  const flat = dom.replace(/[^a-z]/g, "");
  const words = b.name.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !/^(services?|llc|inc|company|shop|repair|contracting|contractors?)$/.test(w));
  return words.some((w) => flat.includes(w)) ? "named" : "other";
}

/**
 * Why this saved address must not be emailed, or null when it's fine. An address Anthony typed in himself is
 * always trusted (email_note "entered by you").
 */
export function emailProblem(b: { name: string; email?: string | null; listed_website?: string | null; email_note?: string | null }): string | null {
  if (!b.email) return null;
  if (b.email_note === "entered by you") return null;
  const clean = cleanEmail(b.email);
  if (!clean) return `the saved address "${b.email}" isn't a working email address`;
  if (clean !== b.email) return `the saved address "${b.email}" has extra characters (should be ${clean})`;
  // Only judged when we know their own site; without one there's nothing to compare the domain with.
  if (b.listed_website && emailOwner(clean, b) === "other") return `${clean.split("@")[1]} looks like another business's domain, not ${b.name}'s`;
  return null;
}

/**
 * Picks the address most likely to reach the owner: their own domain first, then a personal mailbox, never the web designer's.
 * On a hacked site a mailbox could be the spammer's, so there it must have a word from the business's name in it.
 */
export function bestEmail(found: string[], site: string, name?: string, hacked = false): { email: string | null; why: string } {
  const host = emailHost(site);
  const dom = (e: string) => e.split("@")[1];
  const own = found.filter((e) => host === dom(e) || host.endsWith("." + dom(e)) || dom(e).endsWith("." + host));
  const PREFER = ["info", "contact", "office", "hello", "service", "sales"];
  const rank = (e: string) => {
    const i = PREFER.indexOf(e.split("@")[0]);
    return i < 0 ? PREFER.length : i;
  };
  if (own.length) return { email: [...own].sort((a, b) => rank(a) - rank(b))[0], why: "on their website, at their own domain" };
  const others = found.filter((e) => !NOT_THEIRS.test(dom(e)));
  const theirs = others.filter((e) => emailOwner(e, { name: name ?? "", listed_website: site }) !== "other" || !name).filter(
    (e) => !hacked || !name || emailOwner(`x@${e.split("@")[0]}.${dom(e)}`, { name }) === "named",
  );
  if (theirs.length) return { email: theirs[0], why: "on their website" };
  if (hacked && others.some((e) => MAILBOX.test(dom(e)))) return { email: null, why: "their site looks hacked, and the address on it doesn't match their name" };
  if (others.length) return { email: null, why: `only another business's address is on their site (${[...new Set(others.map(dom))].join(", ")})` };
  if (found.length) return { email: null, why: `only the web designer's or a platform's address is on the site (${[...new Set(found.map(dom))].join(", ")})` };
  return { email: null, why: "" };
}

/** Unmistakable spam-injection words. Plain "casino"/"betting" are normal near Atlantic City. */
const SPAM = /slot gacor|situs (judi|slot)|judi online|togel|bandar (judi|togel)|kasyno|viagra|cialis|replica watches/gi;
export const looksHacked = (text: string) => (text.match(SPAM) || []).length >= 2;

const SHARED_SITE = /(^|\.)(facebook|instagram|linktr|yelp|tiktok|linkedin|twitter|x|google|doordash|ubereats|grubhub)\.(com|ee)$/i;
/** A page on Facebook, Yelp, etc. "/contact" and "/about-us" there belong to the platform or to somebody else. */
export function onSharedSite(url: string) {
  try {
    return SHARED_SITE.test(emailHost(url));
  } catch {
    return false;
  }
}

/** Pages on their own site that look like they hold contact details, best guesses first. */
export function contactLinks(html: string, base: string): string[] {
  const out: string[] = [];
  for (const word of [/contact/i, /reach|get-in-touch|quote|estimate/i, /about/i, /location|hours|visit/i])
    for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
      if (!word.test(m[1]) || /^(mailto|tel|javascript):|\.(css|js|png|jpe?g|gif|svg|pdf|webp)(\?|$)/i.test(m[1])) continue;
      try {
        out.push(new URL(m[1].replace(/&amp;/g, "&"), base).toString());
      } catch {}
    }
  return [...new Set(out)];
}

function visibleText(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
}

export async function auditSite(rawUrl: string, name?: string): Promise<Audit> {
  const url = /^https?:\/\//.test(rawUrl) ? rawUrl : `http://${rawUrl}`;
  const host = new URL(url).host;
  const a: Audit = {
    url,
    finalUrl: null,
    reachable: false,
    https: false,
    mobileFriendly: null,
    copyrightYear: null,
    tech: [],
    emails: [],
    issues: [],
    score: 0,
    major: false,
    skipped: null,
  };
  let score = 0;
  const add = (points: number, issue: string, major = false) => {
    score += points;
    a.issues.push(issue);
    if (major) a.major = true;
  };
  if (looksLikeChainPage(rawUrl)) {
    a.skipped = "chain or franchise location page";
    return a;
  }

  const secure = await get(`https://${host}/`);
  const secureDns = lastDnsFail;
  const plain = secure && secure.ok ? null : await get(`http://${host}/`);
  const page = secure && secure.status < 500 ? secure : plain;
  a.https = !!secure && secure.status < 500 && secure.url.startsWith("https://");
  if (!page || page.status >= 400 || !page.html) {
    if (!page && secureDns && lastDnsFail) {
      // The domain itself is gone: their Google listing points at a dead website.
      add(90, "The website on their Google listing no longer exists", true);
      a.score = 90;
      return a;
    }
    // Blocked us, timed out, or a server hiccup: we can't judge it, so don't pitch on a guess.
    a.skipped = page ? `site answered ${page.status}` : "site didn't respond";
    return a;
  }
  a.reachable = true;
  a.finalUrl = page.url;
  const html = page.html;
  const lower = html.toLowerCase();
  const text = visibleText(html);

  // Cloudflare/bot challenge pages aren't their real site.
  if (/just a moment|cf-browser-verification|challenge-platform|attention required/i.test(html.slice(0, 20000))) {
    a.skipped = "bot check page";
    return a;
  }
  const builder = /wixstatic|wix\.com website builder|squarespace|shopify|godaddy\.com\/websites|weebly|webflow|duda|toasttab|popmenu|bentobox|spothopper|owner\.com/i.test(html);
  if (!a.https) add(25, 'No secure connection (https): Chrome shows "Not secure" next to the address');

  a.mobileFriendly = /<meta[^>]+name=["']viewport["']/i.test(html);
  if (!a.mobileFriendly) add(35, "Not built for phones: on a phone the page shows up tiny and zoomed out", true);

  const years = [...text.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map((m) => Number(m[1]));
  const valid = years.filter((y) => y >= 1995 && y <= YEAR);
  if (valid.length) {
    a.copyrightYear = Math.max(...valid);
    const age = YEAR - a.copyrightYear;
    if (age >= 5) add(20, `Footer still says © ${a.copyrightYear}, so it looks abandoned`, !a.https);
    else if (age >= 2) add(10, `Footer says © ${a.copyrightYear}`);
  }

  const gen = html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i)?.[1];
  if (gen) a.tech.push(gen);
  if (/frontpage/i.test(gen || "") || /_vti_/i.test(html)) add(35, "Built with Microsoft FrontPage (early-2000s software)", true);
  if (/swfobject|\.swf["']/i.test(html)) add(35, "Uses Flash, which no browser supports anymore", true);
  if (/best viewed (in|with)/i.test(text)) add(15, 'Still says "best viewed in" an old browser');
  if (/hit counter|site ?meter|visitor(s)? since|you are visitor/i.test(lower)) add(15, "Has an old-school visitor counter");
  if ((html.match(/<table/gi) || []).length >= 6 && !/<(header|nav|section|main)\b/i.test(html))
    add(15, "Old table-based page layout from the 2000s");
  if (/<frameset|<frame\s/i.test(html)) add(35, "Uses frames, a 1990s web technique", true);
  if (/<marquee|<blink/i.test(html)) add(15, "Has scrolling/blinking text effects from the 90s");
  const jq = html.match(/jquery[.-]?(1\.\d+(\.\d+)?)/i)?.[1];
  if (jq) {
    a.tech.push(`jQuery ${jq}`);
    add(5, `Runs very old code (jQuery ${jq})`);
  }
  if (/wix\.com website builder|wixstatic/i.test(html)) a.tech.push("Wix");
  if (/squarespace/i.test(html)) a.tech.push("Squarespace");
  if (/wp-content/i.test(html)) a.tech.push("WordPress");
  if (/godaddy|starfield technologies/i.test(html)) a.tech.push("GoDaddy builder");

  if (/default index\.html|it works!|welcome to nginx|apache2 ubuntu default|this domain is parked|domain (is )?for sale|account suspended/i.test(text))
    add(80, "Shows a placeholder, parked or suspended page instead of the business's website", true);
  if (/lorem ipsum|\{\{\s*\w+\s*\}\}|\bslide 1\b|mysite|your (business|company) name here|sample page/i.test(text))
    add(15, "Has leftover template or placeholder text visible to customers");
  const hacked = looksHacked(text);
  if (hacked) add(80, "Looks hacked: spam links (gambling/pills) are showing on the site", true);
  if (!/href=["']tel:/i.test(html)) add(5, "No tap-to-call phone link");
  if (!builder && a.mobileFriendly === false && text.trim().length < 300) add(10, "Almost no content on the homepage");

  // Every address seen is judged, not just the first: only one that is really theirs ends the search.
  let seen = extractEmails(html);
  const theirs = () => bestEmail(seen, url, name, hacked).email;
  if (!theirs()) {
    // Try their contact page, then the usual contact/about addresses, until an email turns up.
    const host = (u: string) => new URL(u).host.replace(/^www\./, "");
    const tries = [...contactLinks(html, page.url).slice(0, 4), ...["/contact", "/contact-us", "/about", "/about-us"].map((p) => new URL(p, page.url).toString())]
      .filter((u) => host(u) === host(page.url));
    // Two at a time, so a slow site still fits the hosting time limit.
    const urls = [...new Set(tries)].slice(0, 6);
    for (let i = 0; i < urls.length && !theirs(); i += 2) {
      const pages = await Promise.all(urls.slice(i, i + 2).map((u) => get(u, 3500)));
      for (const c of pages) if (c?.html) seen = [...new Set([...seen, ...extractEmails(c.html)])];
    }
  }
  const pick = theirs();
  a.emails = pick ? [pick] : [];
  a.score = Math.min(100, score);
  return a;
}
