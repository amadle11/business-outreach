import { parseJson, type Business } from "./types";
import type { Print } from "./uniqueness";

/**
 * What Anthony Builds sells (Anthony, Dec 27 2026): the website, plus the AI that keeps it working. The website comes
 * first and is paid once; the add-ons are monthly. There are no prices anywhere until Anthony sets them, and nothing
 * here may promise a number. Sell what the owner gets, not the technology.
 */
export type Service = { key: string; name: string; gets: string; soon?: boolean; example: { who: "them" | "you" | "note"; text: string }[] };

export const SERVICES: Service[] = [
  {
    key: "calls", name: "Never Miss a Call", gets: "Miss a call and they get a text back right away. When you can't pick up, the phone still gets answered.",
    example: [{ who: "note", text: "Missed call" }, { who: "you", text: "Hi, this is {name}. Sorry we missed you. How can we help?" }, { who: "them", text: "Are you free this week?" }],
  },
  {
    key: "reviews", name: "Reputation on Autopilot", gets: "Every new Google review gets noticed and gets a reply, so the next customer sees someone cares.",
    example: [{ who: "note", text: "New Google review" }, { who: "them", text: "Great people. Would go back." }, { who: "you", text: "Thank you, that means a lot to all of us here. See you next time." }],
  },
  {
    key: "chat", name: "Always On Chat", gets: "Questions on your website get answered day or night, and a yes turns into a booked job.",
    example: [{ who: "note", text: "On your website, late at night" }, { who: "them", text: "Are you open tomorrow?" }, { who: "you", text: "Here are tomorrow's hours. Want me to pass your name along?" }],
  },
  {
    key: "content", name: "Content Every Month", gets: "Short videos and posts for your pages, made for you, so they never go quiet.", soon: true,
    example: [{ who: "note", text: "This month's posts" }, { who: "you", text: "A short video from {name}, ready for you to approve." }, { who: "them", text: "Looks good. Post it." }],
  },
];

export const BUNDLES = [
  { key: "launch", name: "Launch", line: "The website, built and live.", pick: 0 },
  { key: "grow", name: "Grow", line: "The website, plus any two.", pick: 2 },
  { key: "full", name: "Full Stack", line: "The website, plus everything.", pick: SERVICES.length },
] as const;

const HEX = /^#[0-9a-f]{6}$/i;
const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** The sample's own accent and typefaces, so the section under it looks like it belongs to that business. */
export function offerLook(b: Pick<Business, "design_print">) {
  const p = parseJson<Partial<Print> | null>(b.design_print, null);
  const accent = p?.accent && HEX.test(p.accent) ? p.accent.toLowerCase() : "#2f6fed";
  const font = (f?: string) => (f && /^[A-Za-z0-9 ]{2,40}$/.test(f) ? f : null);
  return { accent, on: contrast(accent, "#ffffff") >= 4.5 ? "#ffffff" : "#141414", display: font(p?.display), body: font(p?.body) };
}
