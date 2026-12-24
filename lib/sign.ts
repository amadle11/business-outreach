import crypto from "node:crypto";

// Signed links for the Monday brief, so Approve, Redesign and Skip work without logging in.
function secret() {
  const s = process.env.CRON_SECRET || process.env.ADMIN_PASSWORD;
  if (!s) throw new Error("CRON_SECRET is not set");
  return s;
}

export function sign(payload: string) {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url").slice(0, 32);
}

/** Ten days: one brief a week, with a few days to spare. */
const validUntil = () => Math.floor(Date.now() / 1000) + 10 * 86400;
export const ACTS = ["approve", "redesign", "skip"] as const;
export type Act = (typeof ACTS)[number];
const same = (want: string, sig: string) => want.length === sig.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig));

/** A link only works for the exact sample it was made for: a rebuilt sample (or the Dec 22 reset) ends the old one. */
type Built = { id: number; custom_built_at: string | null };
const payload = (b: Built, act: string, exp: number) => `v2:${b.id}:${act}:${exp}:${b.custom_built_at ?? ""}`;

/** Link that approves, redesigns or skips one sample. */
export function decisionLink(base: string, b: Built, act: Act) {
  const exp = validUntil();
  return `${base}/r?id=${b.id}&do=${act}&exp=${exp}&sig=${sign(payload(b, act, exp))}`;
}

export function checkDecision(b: Built | null, act: string, exp: number, sig: string) {
  if (!b?.id || !(ACTS as readonly string[]).includes(act) || !exp || exp < Date.now() / 1000) return false;
  return same(sign(payload(b, act, exp)), sig);
}

/** The brief's Approve all link. It opens a page with the list and one button, because mail apps open links by themselves. */
export function approveAllLink(base: string) {
  const exp = validUntil();
  return `${base}/r/all?exp=${exp}&sig=${sign(`v2:all:${exp}`)}`;
}
export function checkApproveAll(exp: number, sig: string) {
  if (!exp || exp < Date.now() / 1000) return false;
  return same(sign(`v2:all:${exp}`), sig);
}
