import { all, batch, eventStmt, one, run } from "./db";
import { freshReviews } from "./places";
import { parseJson, type Business, type Review } from "./types";

/**
 * Reputation on Autopilot: reads a business's Google reviews, writes a reply to each new one, and queues it for a yes.
 * Nothing here can post anywhere. An approved reply is ready for the owner to paste.
 */
export type Draft = { id: number; business_id: number; author: string; rating: number; said: string; draft: string; status: "waiting" | "approved" | "skipped" };

const PRAISE: [RegExp, string][] = [
  [/\b(friendly|kind|nice|staff|team|people|welcoming|helpful)\b/i, "We'll pass this along to the team."],
  [/\b(fast|quick|on time|prompt|same day)\b/i, "We know your time matters, so it's great to hear that."],
  [/\b(price|prices|fair|reasonable|honest)\b/i, "Being fair with people matters to us."],
  [/\b(clean|spotless|quality|great job|perfect)\b/i, "We care about getting it right, so thank you for noticing."],
  [/\b(food|meal|coffee|breakfast|lunch|dinner|delicious)\b/i, "The kitchen will love hearing this."],
];

/** Written from what the review says and nothing else: no invented details, no offers, no excuses. */
export function draftReply(r: Pick<Review, "author" | "rating" | "text">, b: Pick<Business, "phone">): string {
  const first = /^[a-z'’]{2,}/i.exec(r.author.trim())?.[0];
  const hi = first && !/^(google|a|an|the)$/i.test(first) ? `, ${first}` : "";
  if (r.rating >= 4) return `Thank you${hi}! ${PRAISE.find(([re]) => re.test(r.text))?.[1] ?? "We really appreciate you taking the time to write this."} See you next time.`;
  if (r.rating === 3) return `Thanks for the honest review${hi}. We'd like the next one to be better. ${b.phone ? `If you have a minute, call us at ${b.phone} and tell us what would have made the difference.` : "If you have a minute, tell us what would have made the difference."}`;
  return `We're sorry${hi}. That isn't how we want anyone to feel about us. ${b.phone ? `Please call us at ${b.phone} so we can hear what happened and make it right.` : "Please get in touch so we can hear what happened and make it right."}`;
}

const keyOf = (r: Review) => `${r.author}|${r.rating}|${r.text.slice(0, 80)}`;

/** Writes a reply for every saved review that doesn't have one yet. */
export async function queueReplies(b: Pick<Business, "id" | "reviews" | "phone">): Promise<number> {
  const have = new Set((await all<{ key: string }>("SELECT key FROM review_drafts WHERE business_id=?", [b.id])).map((r) => r.key));
  const fresh = parseJson<Review[]>(b.reviews, []).filter((r) => r.rating && !have.has(keyOf(r)));
  if (!fresh.length) return 0;
  await batch([
    ...fresh.map((r) => ({ sql: "INSERT OR IGNORE INTO review_drafts (business_id, key, author, rating, said, draft) VALUES (?,?,?,?,?,?)", args: [b.id, keyOf(r), r.author, r.rating, r.text, draftReply(r, b)] })),
    eventStmt(b.id, "review_drafts", `${fresh.length} review ${fresh.length === 1 ? "reply" : "replies"} written, waiting for a yes`),
  ]);
  return fresh.length;
}

export const drafts = (id: number) => all<Draft>("SELECT * FROM review_drafts WHERE business_id=? ORDER BY status='waiting' DESC, id", [id]);

export async function decideReply(id: number, act: "approved" | "skipped", text: string) {
  const d = await one<Draft>("SELECT * FROM review_drafts WHERE id=?", [id]);
  if (!d || d.status !== "waiting") return;
  await run("UPDATE review_drafts SET status=?, draft=?, decided_at=datetime('now') WHERE id=?", [act, text.trim().slice(0, 1500) || d.draft, id]);
}

/** Once a day, only for businesses where this is switched on (none until there's a paying client). */
export async function watchReviews() {
  const on = await all<Business>("SELECT id, place_id, reviews, phone FROM businesses WHERE offer LIKE '%\"reviews\":\"live\"%' LIMIT 5");
  let n = 0;
  for (const b of on) n += await queueReplies({ ...b, reviews: await freshReviews(b) });
  return n;
}
