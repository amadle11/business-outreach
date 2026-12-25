import { emailOwners } from "./businesses";
import { inSendWindow, whenItSends } from "./clock";
import { all, batch, eventStmt } from "./db";
import { checkEmail, type EmailIssue } from "./email-gate";
import { sendApproved, type SendSummary } from "./send";
import type { Business } from "./types";

/** The lowest quality score a sample may have and still reach Ready. */
export const PASS_SCORE = 8;

/** Everything about a lead except its page and the search data, which are too big to load for a whole list. */
export const LEAN = `id, is_sample, name, category, city, address, phone, email, listed_website, lead_type, site_issues, slug, token, status, channel,
  qa_status, qa_notes, qa_score, ok_to_send, email_note, email_confirmed, build_error, design_brief, redesign_note, custom_built_at,
  CASE WHEN custom_html IS NULL THEN NULL ELSE '1' END AS custom_html, updated_at`;

/** SQL: a sample Anthony may see. Anything else that's built is still being worked on, and counts as Building. */
export const SHOWN = `(is_sample=1 OR (coalesce(qa_status,'')='passed' AND coalesce(qa_score,0)>=${PASS_SCORE} AND custom_html IS NOT NULL))`;
export function isShown(b: Pick<Business, "is_sample" | "qa_status" | "qa_score" | "custom_html">) {
  return !!b.is_sample || (b.qa_status === "passed" && (b.qa_score ?? 0) >= PASS_SCORE && !!b.custom_html);
}

/** How many leads are in each status, with samples that haven't passed the quality check counted as still building. */
export async function shownCounts() {
  const rows = await all<{ status: string; n: number }>(
    `SELECT CASE WHEN status='approved' AND NOT ${SHOWN} THEN 'queued' ELSE status END AS status, count(*) AS n FROM businesses GROUP BY 1`,
  );
  return new Map(rows.map((r) => [r.status, Number(r.n)]));
}

export type Ready = {
  /** Passed the quality check and the address is verified: what Approve all takes. */
  go: Business[];
  /** Passed, but the address can't be used. */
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
    if (b.qa_status === "passed" && (b.qa_score ?? 0) >= PASS_SCORE && b.custom_html) {
      const issue = await checkEmail(b, taken);
      if (issue) r.out.push({ b, issue });
      else r.go.push(b);
    } else r.held.push({ b, reason: b.qa_status === "failed" ? b.qa_notes || "failed the quality check" : "still in the quality check" });
  }
  return r;
}

export type ApproveAllResult = { approved: string[]; left: { id: number; name: string; reason: string }[]; sent: SendSummary | null; more: boolean };

/**
 * Approves every Ready sample with a verified address and starts sending. Sends go out a few per call so each
 * request stays short; call again while `more`. Outside the send window they're marked approved and go out with the
 * next send run.
 */
export async function approveAll(from: string, perCall = 4): Promise<ApproveAllResult> {
  const { go, out, held } = await readySplit();
  const fresh = go.filter((b) => !b.ok_to_send);
  await batch(
    fresh.flatMap((b) => [
      { sql: "UPDATE businesses SET ok_to_send=1, updated_at=datetime('now') WHERE id=?", args: [b.id] },
      eventStmt(b.id, "you_approved", `You approved the sample with Approve all (${from})`),
    ]),
  );
  const sent = go.length && perCall && inSendWindow() ? await sendApproved(go.slice(0, perCall).map((b) => b.id)) : null;
  const moved = sent ? sent.emailed : 0;
  return {
    approved: go.map((b) => b.name),
    left: [...out.map(({ b, issue }) => ({ id: b.id, name: b.name, reason: issue.reason })), ...held.map(({ b, reason }) => ({ id: b.id, name: b.name, reason }))],
    sent,
    // Only keep going while sends really leave the list; practice mode and errors would loop forever.
    more: moved > 0 && go.length > perCall,
  };
}

/** What the Approve all card shows. */
export async function approveAllProps(live: boolean) {
  const { go, out } = await readySplit();
  return {
    live,
    open: inSendWindow(),
    when: whenItSends(),
    go: go.map((b) => ({ id: b.id, name: b.name, email: b.email!, slug: b.slug, score: b.qa_score ?? 0, approved: !!b.ok_to_send })),
    // Samples under the quality bar aren't mentioned here: Anthony never sees those (Dec 24, 2026).
    out: out.map(({ b, issue }) => ({ id: b.id, name: b.name, email: b.email, ...issue })),
  };
}
