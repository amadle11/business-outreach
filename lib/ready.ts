import { all, logEvent, run } from "./db";
import { checkEmail, type EmailIssue } from "./email-gate";
import { sendApproved, type SendSummary } from "./send";
import { inSendWindow } from "./clock";
import type { Business } from "./types";

/** The lowest quality score a sample may have and still reach Ready. */
export const PASS_SCORE = 8;

export type Ready = { go: Business[]; out: { b: Business; issue: EmailIssue }[] };

/** Built samples that passed the quality check, split into "can be emailed" and "left out, and why". */
export async function readySplit(): Promise<Ready> {
  const rows = await all<Business>(
    `SELECT * FROM businesses WHERE status='approved' AND qa_status='passed' AND qa_score>=? AND custom_html IS NOT NULL
       AND is_sample=0 ORDER BY custom_built_at, id`,
    [PASS_SCORE],
  );
  const r: Ready = { go: [], out: [] };
  for (const b of rows) {
    const issue = await checkEmail(b);
    if (issue) r.out.push({ b, issue });
    else r.go.push(b);
  }
  return r;
}

export type ApproveAllResult = { approved: string[]; left: { id: number; name: string; reason: string }[]; sent: SendSummary | null; more: boolean };

/**
 * Approves every Ready sample with a verified address and starts sending. Sends go out a few per call so each
 * request stays short; call again while `more`. Outside weekday 9 to 5 they're marked approved and go out with the
 * next send run.
 */
export async function approveAll(from: string, perCall = 4): Promise<ApproveAllResult> {
  const { go, out } = await readySplit();
  for (const b of go) {
    if (b.ok_to_send) continue;
    await run("UPDATE businesses SET ok_to_send=1, updated_at=datetime('now') WHERE id=?", [b.id]);
    await logEvent(b.id, "you_approved", `You approved the sample with Approve all (${from})`);
  }
  const sent = go.length && inSendWindow() ? await sendApproved(go.slice(0, perCall).map((b) => b.id)) : null;
  const moved = sent ? sent.emailed : 0;
  return {
    approved: go.map((b) => b.name),
    left: out.map(({ b, issue }) => ({ id: b.id, name: b.name, reason: issue.reason })),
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
    go: go.map((b) => ({ id: b.id, name: b.name, email: b.email!, slug: b.slug, score: b.qa_score ?? 0, approved: !!b.ok_to_send })),
    out: out.map(({ b, issue }) => ({ id: b.id, name: b.name, email: b.email, ...issue })),
  };
}
