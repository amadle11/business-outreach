import type { Page } from "puppeteer-core";
import type { Print } from "./uniqueness";

/**
 * Looks at a finished sample the way a picky visitor would and lists what's plainly broken. Runs in the page, so it
 * must stay one self-contained function. Anything marked aria-hidden or data-decor is treated as decoration.
 */
export function layoutProblems(page: Page, phone: boolean): Promise<string[]> {
  return page.evaluate((isPhone: boolean) => {
    const out: string[] = [];
    const vw = document.documentElement.clientWidth;
    const pageH = document.documentElement.scrollHeight;
    const say = (el: Element) => `"${(el.textContent || el.getAttribute("alt") || el.tagName).replace(/\s+/g, " ").trim().slice(0, 40)}"`;
    const seen = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = getComputedStyle(e);
        if (c.display === "none" || c.visibility === "hidden" || Number(c.opacity) < 0.05) return false;
        if (c.position === "fixed" && r.top > innerHeight) return false;
      }
      return true;
    };
    const decor = (el: Element) => !!el.closest("[aria-hidden=true],[data-decor],dialog:not([open]),[hidden],[inert]");
    // Inside something that scrolls sideways on purpose, or a ticker, being past the edge is fine.
    const scroller = (el: Element) => {
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (/(auto|scroll)/.test(getComputedStyle(e).overflowX)) return true;
      return false;
    };
    const texts = [...document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,p,li,a,button,label,dt,dd,td,th,blockquote,figcaption,summary")].filter((e) => seen(e) && !decor(e) && (e.textContent || "").trim());

    // Cut off
    const de = document.documentElement;
    if (de.scrollWidth > innerWidth + 2) out.push(`page is wider than the ${isPhone ? "phone " : ""}screen (${de.scrollWidth}px)`);
    const off = texts.filter((e) => {
      const r = e.getBoundingClientRect();
      return (r.right > vw + 3 || r.left < -3) && !scroller(e) && getComputedStyle(e).position !== "absolute";
    });
    if (off.length) out.push(`text runs off the edge of the screen: ${say(off[0])}`);
    const clipped = texts.filter((e) => {
      const c = getComputedStyle(e);
      return /(hidden|clip)/.test(c.overflowX) && e.scrollWidth > e.clientWidth + 4 && c.display !== "inline" && !scroller(e);
    });
    if (clipped.length) out.push(`text is cut off: ${say(clipped[0])}`);

    // Broken or empty
    const broken = [...document.images].filter((i) => seen(i) && i.complete && i.naturalWidth === 0);
    if (broken.length) out.push(`${broken.length} image(s) failed to load`);
    const has = "img,svg,canvas,video,iframe,input,textarea,select,picture,button";
    const boxes = [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => {
      const r = e.getBoundingClientRect();
      if (r.width < 120 || r.height < 90 || r.width * r.height < 30000 || !seen(e) || decor(e)) return false;
      if ((e.textContent || "").trim() || e.matches(has) || e.querySelector(has)) return false;
      const c = getComputedStyle(e);
      return !/url\(/.test(c.backgroundImage) && !/url\(/.test(getComputedStyle(e, "::before").backgroundImage) && (c.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(c.borderTopWidth) > 0);
    });
    if (boxes.length) out.push(`${boxes.length} empty box${boxes.length > 1 ? "es" : ""} on the page`);
    // A stretch with nothing in it at all, taller than most of a screen.
    const marks = [...texts, ...document.querySelectorAll("img,svg,video,iframe,canvas,input,textarea,select,[data-decor]")]
      .filter(seen)
      .map((e) => e.getBoundingClientRect())
      .map((r) => [r.top + scrollY, r.bottom + scrollY])
      .sort((a, b) => a[0] - b[0]);
    let end = 0;
    let gap = 0;
    for (const [a, b] of [...marks, [pageH, pageH]]) {
      gap = Math.max(gap, a - end);
      end = Math.max(end, b);
    }
    if (gap > (isPhone ? 360 : 420)) out.push(`a big empty area (${Math.round(gap)}px with nothing in it)`);

    // Doubled
    const h1 = [...document.querySelectorAll("h1")].filter(seen);
    if (!h1.length) out.push("page has no main heading");
    if (h1.length > 1) out.push("the main heading appears more than once");
    const heads = [...document.querySelectorAll("h1,h2")].filter((e) => seen(e) && !decor(e)).map((e) => (e.textContent || "").replace(/\s+/g, " ").trim().toLowerCase());
    const twice = heads.find((h, i) => h && heads.indexOf(h) !== i);
    if (twice) out.push(`the same heading appears twice: "${twice.slice(0, 50)}"`);
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
    const dup = ids.find((x, i) => x && ids.indexOf(x) !== i);
    if (dup) out.push(`the same part is on the page twice (#${dup})`);
    const paras = texts.filter((e) => e.tagName === "P").map((e) => (e.textContent || "").replace(/\s+/g, " ").trim()).filter((t) => t.length > 60);
    const again = paras.find((t, i) => paras.indexOf(t) !== i);
    if (again) out.push(`the same paragraph appears twice: "${again.slice(0, 50)}"`);

    // Overlapping headings
    const big = [...document.querySelectorAll<HTMLElement>("h1,h2,h3")].filter((e) => seen(e) && !decor(e));
    for (let i = 0; i < big.length - 1; i++) {
      const [a, b] = [big[i].getBoundingClientRect(), big[i + 1].getBoundingClientRect()];
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 20 && h > 14) {
        out.push(`headings overlap: ${say(big[i])} and ${say(big[i + 1])}`);
        break;
      }
    }
    if (isPhone) {
      const small = texts.filter((e) => e.matches("p,li,dd,td") && !e.querySelector("*") && parseFloat(getComputedStyle(e).fontSize) < 13);
      if (small.length > 3) out.push(`text too small to read on a phone: ${say(small[0])}`);
      const taps = [...document.querySelectorAll<HTMLElement>("a[href^='tel:'],button,input:not([type=hidden]),select")].filter((e) => seen(e) && !decor(e) && e.getBoundingClientRect().height < 34 && getComputedStyle(e).display !== "inline" && !/^(radio|checkbox)$/.test((e as HTMLInputElement).type));
      if (taps.length) out.push(`buttons too small to tap: ${say(taps[0])}`);
    }
    if (!document.querySelector("a[href^='tel:'],form")) out.push("no way to call or get in touch");
    if ((document.body?.innerText || "").trim().length < 700) out.push("page has almost no text");
    return out;
  }, phone);
}

/** Fonts, colors, photos and section shapes of a rendered sample (see lib/uniqueness.ts). Desktop size. */
export async function takePrint(page: Page, name: string): Promise<Print> {
  const raw = await page.evaluate((bizName: string) => {
    const seen = (el: Element) => {
      const r = el.getBoundingClientRect();
      const c = getComputedStyle(el);
      return r.width > 2 && r.height > 2 && c.display !== "none" && c.visibility !== "hidden";
    };
    const hex = (c: string): string | null => {
      const m = c.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);
      if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
      return "#" + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("");
    };
    const famOf = (el: Element | null) => (el ? getComputedStyle(el).fontFamily.split(",")[0].replace(/["']/g, "").trim() : "");
    const vw = document.documentElement.clientWidth;
    const H = document.documentElement.scrollHeight;
    const ground = (el: Element): string => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const h = hex(getComputedStyle(e).backgroundColor);
        if (h) return h;
      }
      return "#ffffff";
    };
    // The page's real background at a grid of points, so nested boxes count for exactly what they cover.
    const tally: Record<string, number> = {};
    const flat = [...document.querySelectorAll<HTMLElement>("body, body *")].filter((e) => seen(e) && getComputedStyle(e).position !== "fixed" && hex(getComputedStyle(e).backgroundColor)).map((e) => ({ r: e.getBoundingClientRect(), h: hex(getComputedStyle(e).backgroundColor)! }));
    let n = 0;
    for (let y = 20; y < H; y += Math.max(30, H / 120))
      for (let x = 20; x < vw; x += vw / 12) {
        let h = "#ffffff";
        for (const f of flat) if (x >= f.r.left && x < f.r.right && y >= f.r.top + scrollY && y < f.r.bottom + scrollY) h = f.h;
        tally[h] = (tally[h] || 0) + 1;
        n++;
      }
    const grounds = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([h, c]) => ({ hex: h, share: c / n })).filter((g) => g.share >= 0.03);

    // The main button's color: the most used solid color on call and submit buttons, neutrals last.
    const btns: Record<string, number> = {};
    for (const e of document.querySelectorAll<HTMLElement>("a[href^='tel:'],button,[type=submit],a[class*=btn],a[class*=cta],a[class*=call]")) {
      const h = seen(e) ? hex(getComputedStyle(e).backgroundColor) : null;
      if (!h) continue;
      const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      btns[h] = (btns[h] || 0) + (Math.max(...v) - Math.min(...v) > 40 ? 10 : 1);
    }
    const accent = Object.entries(btns).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    const KINDS: [string, RegExp][] = [
      ["menu", /\bmenu|pancake|omelet|breakfast|lunch|sandwich|griddle/i], ["quote", /\bquote|estimate|tell us about/i], ["reviews", /\breview|what (?:people|clients|customers|neighbors)|in their words|stars?\b/i],
      ["hours", /\bhours|open (?:today|now)|closed\b/i], ["area", /\btowns?|we (?:cover|serve)|service area|where we work/i], ["story", /\bsince|family|founded|our story|years\b/i],
      ["brands", /\bbrands?|engines? we|makes we|certified/i], ["season", /\bspring|winter|season/i], ["faq", /\bquestions|faq/i], ["work", /\bprojects?|gallery|our work|worked on/i],
      ["services", /\bservices?|what we (?:do|clean|fix)|repair|clean|paint|install/i], ["visit", /\bdirections|find us|visit|address/i], ["call", /\bcall\b/i],
    ];
    // Real sections, outermost first, looking through plain wrappers.
    const blocks: Element[] = [];
    const walk = (el: Element, depth: number) => {
      for (const c of el.children) {
        const r = c.getBoundingClientRect();
        if (!seen(c) || r.height < 60 || r.width < vw * 0.5 || /^(SCRIPT|STYLE|NAV|DIALOG)$/.test(c.tagName) || getComputedStyle(c).position === "fixed") continue;
        if (depth < 3 && (c.tagName === "MAIN" || (c.tagName === "DIV" && r.height > innerHeight * 1.8))) walk(c, depth + 1);
        else blocks.push(c);
      }
    };
    walk(document.body, 0);
    const media = (e: Element) => [...e.querySelectorAll("img,video,iframe,svg")].filter(seen).map((m) => m.getBoundingClientRect()).filter((r) => r.width > 80 && r.height > 80);
    const shape = blocks.map((e) => {
      const r = e.getBoundingClientRect();
      const area = media(e).reduce((s, m) => s + m.width * m.height, 0) / (r.width * r.height);
      const lefts = new Set([...e.querySelectorAll("h2,h3,h4,p,img,li,form,table")].filter(seen).map((x) => Math.round(x.getBoundingClientRect().left / (vw / 8))));
      const head = [...e.querySelectorAll("h1,h2,h3")].map((x) => x.textContent).join(" ");
      const text = (e.textContent || "").slice(0, 1500);
      const kind = e.tagName === "FOOTER" ? "footer" : e.querySelector("h1") ? "hero" : (KINDS.find(([, re]) => re.test(head)) ?? KINDS.find(([, re]) => re.test(text)))?.[0] ?? "other";
      const g = ground(e);
      const v = [1, 3, 5].map((i) => parseInt(g.slice(i, i + 2), 16));
      return { kind, cols: Math.min(lefts.size, 6), media: Math.min(3, Math.round(area * 4)), tall: Math.min(4, Math.round((r.height / innerHeight) * 2)), dark: 0.3 * v[0] + 0.59 * v[1] + 0.11 * v[2] < 110 };
    });

    const h1 = document.querySelector("h1");
    const hr = h1?.getBoundingClientRect();
    const heroBlock = blocks.find((e) => h1 && e.contains(h1));
    const hm = heroBlock ? media(heroBlock).sort((a, b) => b.width * b.height - a.width * a.height)[0] : undefined;
    let where: "none" | "left" | "right" | "behind" | "below" = "none";
    if (hm && hr) {
      if (hm.width > vw * 0.85 && hm.top <= hr.top + 10 && hm.bottom >= hr.bottom - 10) where = "behind";
      else if (hm.top >= hr.bottom - 20) where = "below";
      else where = hm.left + hm.width / 2 > vw / 2 ? "right" : "left";
    } else if (heroBlock && /url\(/.test(getComputedStyle(heroBlock).backgroundImage)) where = "behind";

    const photos = [...document.images].filter((i) => seen(i) && i.getBoundingClientRect().width > 90 && i.getBoundingClientRect().height > 70 && !/\.svg/i.test(i.src)).map((i) => i.currentSrc || i.src);
    for (const e of document.querySelectorAll<HTMLElement>("body *")) {
      const m = getComputedStyle(e).backgroundImage.match(/url\("?([^")]+)"?\)/);
      if (m && !m[1].startsWith("data:image/svg") && e.getBoundingClientRect().width > 90 && seen(e)) photos.push(m[1]);
    }
    const lines = (document.body.innerText || "")
      .split(/\n|(?<=[.!?])\s+/)
      .map((l) => l.split(bizName).join("").toLowerCase().replace(/[^a-z' ]/g, " ").replace(/\s+/g, " ").trim())
      .filter((l) => l.split(" ").length >= 6);
    return {
      display: famOf(h1 ?? document.querySelector("h2")),
      body: famOf([...document.querySelectorAll("p")].find((p) => seen(p) && (p.textContent || "").length > 40) ?? document.body),
      grounds,
      accent,
      hero: { media: where, align: h1 ? getComputedStyle(h1).textAlign.replace("start", "left") : "left", size: h1 ? Math.round((parseFloat(getComputedStyle(h1).fontSize) / vw) * 100) : 0 },
      blocks: shape,
      photos,
      lines: [...new Set(lines)].slice(0, 160),
    };
  }, name);

  const photos: Print["photos"] = [];
  for (const url of raw.photos) photos.push({ url: url.startsWith("data:") ? `data:${url.length}:${url.slice(-60)}` : url, hash: await photoHash(page, url) });
  return { ...raw, photos };
}

/** A small "what does it look like" code for a photo, so the same photo is caught at another size or address. */
async function photoHash(page: Page, url: string): Promise<string | null> {
  try {
    let src = url;
    if (!url.startsWith("data:")) {
      const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) return null;
      src = `data:${r.headers.get("content-type") || "image/jpeg"};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
    }
    return await page.evaluate(async (s: string) => {
      const i = new Image();
      i.src = s;
      await i.decode();
      const c = document.createElement("canvas");
      c.width = 9;
      c.height = 8;
      const g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(i, 0, 0, 9, 8);
      const d = g.getImageData(0, 0, 9, 8).data;
      const lum = (x: number, y: number) => d[(y * 9 + x) * 4] * 0.3 + d[(y * 9 + x) * 4 + 1] * 0.59 + d[(y * 9 + x) * 4 + 2] * 0.11;
      let bits = "";
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += lum(x, y) > lum(x + 1, y) ? "1" : "0";
      return BigInt("0b" + bits).toString(16).padStart(16, "0");
    }, src);
  } catch {
    return null;
  }
}

/** The same photo used twice on one page. */
export function repeatedPhotos(p: Print, same: (a: Print["photos"][number], b: Print["photos"][number]) => boolean): string[] {
  const n = p.photos.filter((a, i) => p.photos.findIndex((b) => same(a, b)) !== i).length;
  return n ? [`the same photo is used more than once (${n} repeat${n > 1 ? "s" : ""})`] : [];
}
