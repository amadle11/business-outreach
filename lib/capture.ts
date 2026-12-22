import type { Browser, Page } from "puppeteer-core";

/**
 * Opens a sample the way a visitor in New Jersey sees it, lets the animations finish, and captures it for the
 * quality check. Two things here once made every sample fail, so tests/capture.test.ts guards them:
 *  - The page is judged from its ORIGINAL HTML. Reading it back out of the running frame and loading that ran every
 *    script twice: doubled badges, broken headlines, sections stuck invisible.
 *  - Only our own frame (data-custom-site) counts. Netlify's free plan adds a "Powered by Netlify" badge in a frame
 *    of its own, and checking that badge reported "almost no text, no main heading" on every standard design.
 */
export type Capture = { view: string; full: string; checks: string[]; html: string | null };

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const UA_PHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The custom design's untouched HTML, or null when the page is the standard design. */
export function customHtml(page: Page): Promise<string | null> {
  return page.evaluate(() => document.querySelector("iframe[data-custom-site]")?.getAttribute("srcdoc") || null);
}

export async function capture(browser: Browser, url: string, phone: boolean): Promise<Capture> {
  const newPage = async () => {
    const pg = await browser.newPage();
    await pg.setUserAgent({ userAgent: phone ? UA_PHONE : UA });
    await pg.emulateTimezone("America/New_York");
    await pg.setViewport(
      phone
        ? { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
        : { width: 1366, height: 850, deviceScaleFactor: 1 },
    );
    return pg;
  };
  const page = await newPage();
  let inner: Page | null = null;
  const errors: string[] = [];
  const onError = (e: unknown) => errors.push(String((e as Error).message ?? e).slice(0, 120));
  page.on("pageerror", onError);
  try {
    const res = await page.goto(url, { waitUntil: "networkidle2", timeout: 40000 }).catch(() => null);
    // A server error isn't the design's fault: stop here so it's retried instead of counted as a failed check.
    if (res && res.status() >= 400) throw new Error(`the sample page answered HTTP ${res.status()}`);
    await wait(3000);
    const view = Buffer.from(await page.screenshot({ type: "jpeg", quality: 70 })).toString("base64");
    // A custom design sits in a full-screen frame: open its HTML on its own page to check and capture all of it.
    const html = await customHtml(page);
    let target = page;
    if (html) {
      errors.length = 0; // the same scripts run again below
      inner = await newPage();
      inner.on("pageerror", onError);
      await inner.setContent(html, { waitUntil: "load", timeout: 40000 }).catch(() => null);
      await wait(3000);
      target = inner;
    }
    // Scroll through so scroll-triggered reveals finish ("instant": a site with smooth scrolling would never reach the end).
    await target
      .evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += 300) {
          window.scrollTo({ top: y, behavior: "instant" });
          await new Promise((r) => setTimeout(r, 150));
        }
        await new Promise((r) => setTimeout(r, 800));
        window.scrollTo({ top: 0, behavior: "instant" });
      })
      .catch(() => {});
    await wait(1500);
    const checks = await target
      .evaluate((isPhone: boolean) => {
        const out: string[] = [];
        const de = document.documentElement;
        if (isPhone && de.scrollWidth > window.innerWidth + 2) out.push(`page is wider than the phone screen (${de.scrollWidth}px)`);
        const broken = [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.getBoundingClientRect().width > 40);
        if (broken.length) out.push(`${broken.length} image(s) failed to load`);
        if ((document.body?.innerText || "").trim().length < 400) out.push("page has almost no text");
        if (!document.querySelector("h1")) out.push("page has no main heading");
        return out;
      }, phone)
      .catch(() => ["couldn't inspect the page"]);
    if (errors.length) checks.push(`script errors: ${errors.slice(0, 2).join("; ")}`);
    const h = await target.evaluate(() => document.documentElement.scrollHeight);
    const full = Buffer.from(
      await target.screenshot({
        type: "jpeg",
        quality: 55,
        clip: { x: 0, y: 0, width: phone ? 390 : 1366, height: Math.min(h, phone ? 7000 : 5500) },
        captureBeyondViewport: true,
      }),
    ).toString("base64");
    return { view, full, checks, html };
  } finally {
    await page.close();
    if (inner) await inner.close();
  }
}
