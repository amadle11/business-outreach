import type { Browser, Page } from "puppeteer-core";
import { layoutProblems, takePrint } from "./inspect";
import type { Print } from "./uniqueness";

/**
 * Opens a sample the way a visitor in New Jersey sees it, lets the animations finish, and captures it for the
 * quality check. Two things here once made every sample fail, so tests/capture.test.ts guards them:
 *  - The page is judged from its ORIGINAL HTML. Reading it back out of the running frame and loading that ran every
 *    script twice: doubled badges, broken headlines, sections stuck invisible.
 *  - Only our own frame (data-custom-site) counts. Netlify's free plan adds a "Powered by Netlify" badge in a frame
 *    of its own, and the check once judged that badge instead of the sample.
 */
/** `parts` is the full page cut into screen-sized pieces: a whole phone page in one picture is too tall for the reviewer (8000px) and shrinks to nothing. */
export type Capture = { view: string; full: string; parts: string[]; checks: string[]; html: string; print: Print | null };

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const UA_PHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The design's untouched HTML, or null when there's no sample at this address. */
export function customHtml(page: Page): Promise<string | null> {
  return page.evaluate(() => document.querySelector("iframe[data-custom-site]")?.getAttribute("srcdoc") || null);
}

/** Opens a sample at its web address. */
export async function capture(browser: Browser, url: string, phone: boolean, name = ""): Promise<Capture> {
  const page = await newPage(browser, phone);
  let html: string | null;
  try {
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 40000 }).catch(() => null);
    // A server error isn't the design's fault: stop here so it's retried instead of counted as a failed check.
    if (!res || res.status() >= 400) throw new Error(`the sample page answered ${res ? `HTTP ${res.status()}` : "nothing"}`);
    html = await customHtml(page);
  } finally {
    await page.close();
  }
  if (!html) throw new Error("there's no sample at that address");
  return captureHtml(browser, html, phone, name, new URL(url).origin);
}

async function newPage(browser: Browser, phone: boolean) {
  const pg = await browser.newPage();
  await pg.setUserAgent({ userAgent: phone ? UA_PHONE : UA });
  await pg.emulateTimezone("America/New_York");
  await pg.setViewport(
    phone
      ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { width: 1440, height: 900, deviceScaleFactor: 1 },
  );
  return pg;
}

/** Renders the design's HTML by itself, checks it, and takes its pictures and its print. */
export async function captureHtml(browser: Browser, html: string, phone: boolean, name = "", origin?: string): Promise<Capture> {
  const page = await newPage(browser, phone);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String((e as Error).message ?? e).slice(0, 120)));
  try {
    // Photos kept in the app are linked as /samples/..., which needs to know which site it's on.
    const doc = origin ? html.replace(/<head([^>]*)>/i, `<head$1><base href="${origin}/">`) : html;
    await page.setContent(doc, { waitUntil: "load", timeout: 45000 }).catch(() => null);
    await wait(3500);
    const view = Buffer.from(await page.screenshot({ type: "jpeg", quality: 78 })).toString("base64");
    // Scroll through so scroll-triggered reveals finish ("instant": a site with smooth scrolling would never reach the end).
    await page
      .evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += 300) {
          window.scrollTo({ top: y, behavior: "instant" });
          await new Promise((r) => setTimeout(r, 120));
        }
        await new Promise((r) => setTimeout(r, 800));
        window.scrollTo({ top: 0, behavior: "instant" });
      })
      .catch(() => {});
    await wait(1500);
    // The checks are compiled TypeScript; this helper name has to exist inside the page.
    await page.evaluate("globalThis.__name = (f) => f");
    const checks = await layoutProblems(page, phone);
    if (errors.length) checks.push(`script errors: ${errors.slice(0, 2).join("; ")}`);
    const print = phone ? null : await takePrint(page, name);
    // Bars pinned to the screen would be drawn over the middle of a full-length picture.
    await page.addStyleTag({ content: "[data-callbar]{display:none!important}" }).catch(() => null);
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    const full = Buffer.from(
      await page.screenshot({
        type: "jpeg",
        quality: 62,
        clip: { x: 0, y: 0, width: phone ? 390 : 1440, height: Math.min(h, phone ? 9000 : 7500) },
        captureBeyondViewport: true,
      }),
    ).toString("base64");
    const parts: string[] = [];
    const width = phone ? 390 : 1440;
    const end = Math.min(h, phone ? 9000 : 7500);
    for (let y = 0; y < end; y += 1500)
      parts.push(
        Buffer.from(
          await page.screenshot({ type: "jpeg", quality: 70, clip: { x: 0, y, width, height: Math.min(1500, end - y) }, captureBeyondViewport: true }),
        ).toString("base64"),
      );
    return { view, full, parts, checks, html, print };
  } finally {
    await page.close();
  }
}
