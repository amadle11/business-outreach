import Anthropic from "@anthropic-ai/sdk";
import type { Browser } from "puppeteer-core";
import { captureHtml, type Capture } from "./capture";
import { copyProblems } from "./copycheck";
import { repeatedPhotos } from "./inspect";
import { PASS_SCORE } from "./ready";
import { textOf, wrongTrade } from "./trade";
import type { Business } from "./types";
import { samePhoto, uniqueness, type Other, type Print } from "./uniqueness";

/**
 * The quality check. First the hard rules, any one of which fails a sample outright: broken or cut-off layout, empty
 * boxes, doubled parts, repeated photos, another trade's words, generic copy, or looking like another sample. Only
 * then does Claude score it next to a real, well-designed local business site.
 */
export type Verdict = { pass: boolean; score: number | null; notes: string; hard: string[]; closest: string; print: Print | null; changed: string | null; desktop: Capture; phone: Capture };
/** Set when Anthony sent the last version back: his note, and pictures of that version. */
export type SentBack = { note: string; desktop: string | null; phone: string | null };
export type Reference = { url: string; desktop: string; phone: string };

/** Real sites by local businesses, made by good designers. They're opened fresh for each check, never stored. */
const REFERENCES = {
  food: ["https://www.goldendinerny.com/", "https://nativeedgelandscape.com/"],
  trades: ["https://nativeedgelandscape.com/", "https://www.goldendinerny.com/"],
};
const FOOD = /restaurant|diner|caf[eé]|pizz|bakery|deli|coffee|bar\b|grill|food|ice cream|breakfast|seafood|produce/i;
export const kindOfReference = (b: { name: string; category?: string | null }) => (FOOD.test(`${b.name} ${b.category ?? ""}`) ? "food" : "trades") as keyof typeof REFERENCES;

export async function openReference(browser: Browser, kind: keyof typeof REFERENCES): Promise<Reference> {
  for (const url of REFERENCES[kind]) {
    const shots: string[] = [];
    for (const phone of [false, true]) {
      const page = await browser.newPage();
      try {
        await page.setViewport(phone ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1440, height: 900 });
        const res = await page.goto(url, { waitUntil: "load", timeout: 40000 }).catch(() => null);
        if (!res || res.status() >= 400) break;
        await new Promise((r) => setTimeout(r, 4000));
        shots.push(Buffer.from(await page.screenshot({ type: "jpeg", quality: 75 })).toString("base64"));
      } catch {
        break;
      } finally {
        await page.close();
      }
    }
    if (shots.length === 2) return { url, desktop: shots[0], phone: shots[1] };
  }
  throw new Error("none of the reference sites loaded");
}

const PROMPT = `You are the final quality check before a sample website goes to the owner of a real local business as a sales pitch.
Images 1 and 2 are the bar: a REAL, professionally designed site of another local business (desktop, then phone). The rest are the CANDIDATE: desktop first screen, desktop full page, phone first screen, phone full page. The bar shows a level of craft, not a style to match.

Judge as a hard-to-impress design director who bills for this work in 2026. Ask: would this business's owner believe a studio designed it for them and nobody else?
Score 1-10 against the bar:
- 9-10: a studio would put it in its portfolio. 8: as finished and distinctive as the bar, nothing an owner would notice as wrong. 7: decent, but template-like or with a visible flaw. 6 or less: generic, awkward or broken.
Most first drafts deserve 6 or 7. Do not round up.

Fail it outright, whatever the score, for any of these (list them in "fails"):
- it could belong to another business in the trade if the name were swapped
- photos that are generic stock, repeated, off-trade, stretched, blurry, or don't match what the text beside them says
- content from another trade
- placeholder text, empty boxes or large dead areas
- broken, overlapping, misaligned or duplicated elements
- anything cut off, cramped or hard to read on the phone
- filler copy that would fit any business
- text that is hard to read over a photo or color
- more than one competing main call to action on the first screen
Pinned call bars are left out of the full-page pictures; the strip of empty space at the very bottom of the phone page is where that bar sits, so it is not a flaw. Animation may leave small differences between pictures.

Reply with only JSON: {"score": n, "fails": ["..."], "problems": ["specific, fixable problem with where it is", ...], "strengths": "one sentence", "summary": "one sentence"}`;

const sentBackPrompt = (note: string) => `

The client sent the last version back with this note: "${note}"
Check every point in it against the candidate. An owner comparing old and new for five seconds must be able to see that the note was followed. Add two fields to the JSON: "note_followed": true only if every point is clearly and visibly dealt with, otherwise false; "changed": one or two plain sentences to the client saying what is different now, point by point, only things you can see.`;

const img = (data: string): Anthropic.ImageBlockParam => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });

async function review(client: Anthropic, model: string, b: Business, brief: string | null, ref: Reference, d: Capture, m: Capture, back: SentBack | null, rules: string[]) {
  const say = (text: string): Anthropic.TextBlockParam => ({ type: "text", text });
  const msg = await client.messages.create({
    model,
    max_tokens: 6000,
    thinking: { type: "adaptive" },
    messages: [
      {
        role: "user",
        content: [
          say("The bar, desktop:"), img(ref.desktop),
          say("The bar, phone:"), img(ref.phone),
          say("Candidate, desktop first screen:"), img(d.view),
          say("Candidate, desktop full page, top to bottom in pieces (the cuts between pieces are ours):"), ...d.parts.map(img),
          say("Candidate, phone first screen:"), img(m.view),
          say("Candidate, phone full page, top to bottom in pieces:"), ...m.parts.map(img),
          ...(back?.desktop ? [say("The version that was sent back, desktop first screen:"), img(back.desktop)] : []),
          ...(back?.phone ? [say("The version that was sent back, phone first screen:"), img(back.phone)] : []),
          say(`The business: ${b.name}, ${b.category ?? "local business"}, ${b.city ?? ""} NJ.${brief ? `\nIts design brief: ${brief}` : ""}\n\n${PROMPT}${rules.length ? `\n\nThis client's standing rules, from samples sent back before. Breaking one is a problem; breaking it badly is a fail:\n${rules.map((r) => `- ${r}`).join("\n")}` : ""}${back ? sentBackPrompt(back.note) : ""}`),
        ],
      },
    ],
  });
  const text = msg.content.filter((c): c is Anthropic.TextBlock => c.type === "text").map((c) => c.text).join("");
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error("the review gave no answer");
  const r = JSON.parse(json) as { note_followed?: boolean; changed?: string; score: number; fails?: string[]; problems?: string[]; strengths?: string; summary?: string };
  const fails = r.fails ?? [];
  // No clear yes counts as a no: a redesign that ignores the note must never come back to him.
  if (back && r.note_followed !== true) fails.unshift(`the redesign doesn't clearly follow the note "${back.note.slice(0, 200)}"${r.changed ? ` (${r.changed})` : ""}`);
  return { changed: r.changed ?? null, score: Number(r.score) || 0, fails, problems: r.problems ?? [], summary: r.summary ?? "", strengths: r.strengths ?? "" };
}

/** Every hard rule, no AI. */
export async function hardCheck(browser: Browser, html: string, b: Business, others: Other[], origin?: string) {
  const desktop = await captureHtml(browser, html, false, b.name, origin);
  const phone = await captureHtml(browser, html, true, b.name, origin);
  const text = textOf(html);
  const hard = [...desktop.checks.map((c) => `computer: ${c}`), ...phone.checks.map((c) => `phone: ${c}`), ...copyProblems(text, b)];
  const trade = wrongTrade(text, b);
  if (trade) hard.push(trade);
  let closest = "no other sample to compare with yet";
  if (desktop.print) {
    hard.push(...repeatedPhotos(desktop.print, samePhoto));
    const u = uniqueness(desktop.print, others.filter((o) => o.id !== b.id));
    hard.push(...u.problems);
    if (u.closest) closest = `closest other sample: ${u.closest.name} (layout ${Math.round(u.closest.layout * 100)}% alike, section order ${Math.round(u.closest.order * 100)}% alike)`;
  }
  return { desktop, phone, hard, closest, print: desktop.print };
}

export async function judge(
  browser: Browser, client: Anthropic, model: string, html: string, b: Business, brief: string | null, others: Other[], ref: Reference, origin?: string, back: SentBack | null = null, rules: string[] = [],
): Promise<Verdict> {
  const h = await hardCheck(browser, html, b, others, origin);
  if (h.hard.length) return { ...h, changed: null, pass: false, score: null, notes: h.hard.join("; ") };
  // One reading can swing a point either way on the same page, so three are taken and the middle one stands.
  const reads = await Promise.all([1, 2, 3].map(() => review(client, model, b, brief, ref, h.desktop, h.phone, back, rules)));
  const rank = (x: (typeof reads)[number]) => x.score - x.fails.length / 10;
  const r = [...reads].sort((x, y) => rank(x) - rank(y))[1];
  const pass = r.score >= PASS_SCORE && !r.fails.length;
  const list = [...r.fails.map((f) => `Fail: ${f}`), ...r.problems];
  const notes = `Score ${r.score}/10 (readings ${reads.map((x) => x.score).join(", ")}) against ${new URL(ref.url).host.replace(/^www\./, "")}. ${r.summary}${list.length ? ` Problems: ${list.join("; ")}` : ""} (${h.closest})`;
  return { ...h, changed: r.changed, pass, score: r.score, notes };
}
