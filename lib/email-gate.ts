import { emailOwner } from "./audit";
import { emailTakenBy } from "./businesses";
import type { Business } from "./types";

/**
 * The address check every sample has to pass before it counts as Ready, and again before anything is sent.
 * Two real mistakes from Dec 22 it has to stop: a diner's sample addressed to a wine store, and an address saved
 * with "mailto." stuck on the front. A free mailbox (Gmail, AOL...) can belong to anyone, so it only counts once it
 * was seen on the business's own website or you confirmed it.
 */
export type EmailIssue = { reason: string; canConfirm: boolean };

const STUCK = /^\s*(?:https?:\/\/)?mailto\s*[:.]\s*/i;
const SHAPE = /^[a-z0-9][a-z0-9._%+'-]*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,10}$/;
const NOBODY = /^(?:no-?reply|do-?not-?reply|donotreply|postmaster|mailer-daemon|abuse|webmaster|wordpress)@/;
export const SEEN_ON_SITE = /^on their website/;

/** Tidies an address as it is saved: no "mailto:", no spaces, lower case. Null when there's nothing left. */
export function cleanEmail(raw: string | null | undefined): string | null {
  const v = (raw ?? "").replace(STUCK, "").replace(/\?.*$/, "").trim().toLowerCase();
  return v || null;
}

type Lead = Pick<Business, "name" | "email" | "listed_website" | "email_note"> & { email_confirmed?: number | null };

/** Everything that can be told from the lead alone. Null means the address is good to use. */
export function emailIssue(b: Lead): EmailIssue | null {
  if (!b.email?.trim()) return { reason: `no email address${b.email_note ? ` (${b.email_note})` : ""}`, canConfirm: false };
  if (STUCK.test(b.email)) return { reason: `the saved address has "mailto" stuck on the front, so it would bounce`, canConfirm: false };
  const e = b.email.trim().toLowerCase();
  if (!SHAPE.test(e) || e.includes("..")) return { reason: "the saved address isn't a valid email address", canConfirm: false };
  if (NOBODY.test(e)) return { reason: "nobody reads that address (it's an automatic one)", canConfirm: false };
  if (b.email_confirmed || b.email_note === "entered by you") return null;
  const dom = e.split("@")[1];
  const owner = emailOwner(e, b);
  if (owner === "other") return { reason: `${dom} looks like another business's address, not ${b.name}'s`, canConfirm: true };
  if (owner === "mailbox" && !SEEN_ON_SITE.test(b.email_note ?? ""))
    return { reason: `it's a personal ${dom} address that hasn't been matched to ${b.name}`, canConfirm: true };
  return null;
}

/** The full check, including whether another lead has the same address. */
export async function checkEmail(b: Business, taken: (email: string, id: number) => string | null | Promise<string | null> = emailTakenBy): Promise<EmailIssue | null> {
  const own = emailIssue(b);
  if (own) return own;
  const other = await taken(b.email!, b.id);
  return other ? { reason: `${other} has the same address, so it may not be theirs`, canConfirm: false } : null;
}
