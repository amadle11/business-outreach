import { emailOwners } from "./businesses";
import { all } from "./db";
import { checkEmail, type EmailIssue } from "./email-gate";
import { IS_SITE, leadTrack } from "./tracks";
import type { Business } from "./types";

/** The lowest quality score a sample may have and still reach Ready. */
export const PASS_SCORE = 8;

/** Everything about a lead except its page and the search data, which are too big to load for a whole list. */
export const LEAN = `id, is_sample, name, category, city, address, phone, email, tracks, offer, contacted_at, follow_up_at, followups_sent, views, last_reply_at, needs_response, listed_website, lead_type, site_issues, slug, token, status, channel,
  qa_status, qa_notes, qa_score, ok_to_send, email_note, email_confirmed, build_error, design_brief, redesign_note, custom_built_at,
  CASE WHEN custom_html IS NULL THEN NULL ELSE '1' END AS custom_html, updated_at`;

/**
 * SQL: something Anthony may see. A website sample has to pass the quality check first; until then it counts as being
 * built. Systems and Automations leads show a finished demo, so there is nothing to wait for.
 */
export const SHOWN = `(is_sample=1 OR NOT ${IS_SITE} OR (coalesce(qa_status,'')='passed' AND coalesce(qa_score,0)>=${PASS_SCORE} AND custom_html IS NOT NULL))`;
export function isShown(b: Pick<Business, "is_sample" | "qa_status" | "qa_score" | "custom_html" | "tracks">) {
  return !!b.is_sample || leadTrack(b).key !== "sites" || (b.qa_status === "passed" && (b.qa_score ?? 0) >= PASS_SCORE && !!b.custom_html);
}

export type Ready = {
  /** Passed the quality check and the address is verified: what can be approved. */
  go: Business[];
  /** Fine, but the address can't be used. */
  out: { b: Business; issue: EmailIssue }[];
  /** Built but held back by the quality check, or still in it. */
  held: { b: Business; reason: string }[];
};

/** Every built sample, split into "can be emailed" and "left out, and why". */
export async function readySplit(): Promise<Ready> {
  const rows = await all<Business>(`SELECT ${LEAN} FROM businesses WHERE status='approved' AND is_sample=0 ORDER BY custom_built_at, id`);
  const r: Ready = { go: [], out: [], held: [] };
  if (!rows.length) return r;
  const taken = await emailOwners();
  for (const b of rows) {
    if (isShown(b)) {
      const issue = await checkEmail(b, taken);
      if (issue) r.out.push({ b, issue });
      else r.go.push(b);
    } else r.held.push({ b, reason: b.qa_status === "failed" ? b.qa_notes || "failed the quality check" : "still in the quality check" });
  }
  return r;
}
