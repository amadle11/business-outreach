import { FIRST_SEND, nyDate, onHold } from "./clock";
import { all, one } from "./db";
import { emailIssue } from "./email-gate";
import { fmtDate } from "./format";
import { dailyLimit, limitReached, nextStep, usedToday } from "./limit";
import { PASS_SCORE, readySplit } from "./ready";
import { scrub } from "./scrub";
import { setupProblems, type Settings } from "./settings";
import { IS_SITE, leadTrack } from "./tracks";
import type { Business } from "./types";

// What the home page shows (Anthony, Dec 28 2026): the whole pipeline in six numbers, each with what changed last and
// when, and how the leads split into the two tracks (good site or bad site, Anthony, Dec 29). It only reads.

/** What changed last. `at` is a database date, null when the app doesn't save one. */
export type Latest = { text: string; id: number | null; at: string | null };
export type Blocked = { id: number | null; name: string; reason: string; at: string | null };

/** Found and kept. The search also saves the ones it set aside (`modern_site`) and the ones it is still looking at. */
const KEPT = "is_sample=0 AND status NOT IN ('modern_site','checking')";
const day = (at: string) => nyDate(new Date(at.slice(0, 19).replace(" ", "T") + "Z"));

/** A checker's note in one short, plain line: no contact details, no dashes. */
export function plain(note: string, max = 180): string {
  const s = scrub(note).replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/\s+/g, " ").trim();
  return s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, "").replace(/[\s,.;:(]+$/, "")}…`;
}

/** Why no email goes out right now, in full sentences. Empty when sending is really on. */
export function sendingOff(s: Settings): string[] {
  return [
    s.live_sending !== "1" && "Practice mode is on, so no business gets an email.",
    s.autopilot !== "1" && "Autopilot is off, so approved ones wait.",
    onHold() && `Nothing goes out before ${fmtDate(FIRST_SEND)}.`,
    ...setupProblems(s).map((p) => `${p[0].toUpperCase()}${p.slice(1)}.`),
  ].filter((x): x is string => !!x);
}

export async function homeNumbers(s: Settings) {
  type Hit = { id: number; name: string; at: string };
  const REAL = "FROM events e JOIN businesses b ON b.id=e.business_id WHERE e.type IN ('email_sent','followup_sent') AND b.is_sample=0";
  const lastSite = (col: "custom_built_at" | "qa_at", where: string) =>
    one<Hit>(`SELECT id, name, ${col} AS at FROM businesses WHERE is_sample=0 AND ${IS_SITE} AND custom_html IS NOT NULL AND ${col} IS NOT NULL AND ${where} ORDER BY ${col} DESC LIMIT 1`);
  const [split, count, mails, newLead, newMail, site, lastBuilt, lastPassed, total, recent, lastSent, replies, lastReply, checked, used, full] = await Promise.all([
    readySplit(),
    one<{ n: number }>(`SELECT count(*) AS n FROM businesses WHERE ${KEPT}`),
    all<Business>("SELECT id, name, email, listed_website, email_note, email_confirmed, status, site_call FROM businesses WHERE is_sample=0 AND email IS NOT NULL"),
    one<Hit>(`SELECT id, name, created_at AS at FROM businesses WHERE ${KEPT} ORDER BY created_at DESC, id DESC LIMIT 1`),
    one<Hit>("SELECT b.id, b.name, e.created_at AS at FROM events e JOIN businesses b ON b.id=e.business_id WHERE e.type='edit' AND e.detail LIKE 'Email found:%' AND b.is_sample=0 ORDER BY e.id DESC LIMIT 1"),
    // The demos never go through the quality check, so only websites are counted as built and passed.
    one<{ built: number; building: number; checking: number }>(
      `SELECT sum(custom_html IS NOT NULL) AS built, sum(status='queued') AS building, sum(status='approved' AND custom_html IS NOT NULL AND qa_status IS NULL) AS checking
         FROM businesses WHERE is_sample=0 AND ${IS_SITE}`,
    ),
    lastSite("custom_built_at", "1"),
    lastSite("qa_at", `qa_status='passed' AND qa_score>=${PASS_SCORE}`),
    // Emails that really went to a business. Practice copies and made up businesses don't count.
    one<{ n: number }>(`SELECT count(*) AS n ${REAL}`),
    all<{ at: string }>(`SELECT e.created_at AS at ${REAL} AND e.created_at >= datetime('now','-2 days')`),
    one<Hit & { type: string }>(`SELECT b.id, b.name, e.created_at AS at, e.type ${REAL} ORDER BY e.id DESC LIMIT 1`),
    one<{ n: number }>("SELECT count(*) AS n FROM businesses WHERE needs_response=1"),
    one<Hit>("SELECT b.id, b.name, b.last_reply_at AS at FROM events e JOIN businesses b ON b.id=e.business_id WHERE e.type='reply' AND b.last_reply_at IS NOT NULL ORDER BY b.last_reply_at DESC LIMIT 1"),
    all<{ id: number; at: string | null }>("SELECT id, qa_at AS at FROM businesses WHERE is_sample=0 AND status='approved'"),
    usedToday().catch(() => null),
    limitReached(),
  ]);

  // Verified means the address passes the same check that runs right before a send.
  const uses = new Map<string, number>();
  for (const b of mails) uses.set(b.email!.toLowerCase(), (uses.get(b.email!.toLowerCase()) ?? 0) + 1);
  const kept = mails.filter((b) => !["modern_site", "checking"].includes(b.status));
  const verified = kept.filter((b) => !emailIssue(b) && uses.get(b.email!.toLowerCase()) === 1).length;
  const leadLatest: Latest | null =
    newMail && (!newLead || newMail.at > newLead.at) ? { ...newMail, text: `${newMail.name}, email address found` } : newLead && { ...newLead, text: `${newLead.name}, added` };
  const passed = split.go.filter((b) => leadTrack(b).key === "sites");

  // What is stuck, and on what.
  const dates = new Map(checked.map((r) => [Number(r.id), r.at]));
  const off = [...sendingOff(s), ...(full ? [`${full[0].toUpperCase()}${full.slice(1)}.`] : [])];
  const next = nextStep();
  const blocked: Blocked[] = [
    ...(off.length ? [{ id: null, name: "Sending", reason: off.join(" "), at: null }] : []),
    ...split.held.filter(({ b }) => b.qa_status === "failed").map(({ b, reason }) => ({ id: b.id, name: b.name, reason: `Its website was held back: ${plain(reason)}`, at: dates.get(Number(b.id)) ?? null })),
    ...split.out.map(({ b, issue }) => ({ id: b.id, name: b.name, reason: `Finished, but it can't be emailed: ${plain(issue.reason)}`, at: dates.get(Number(b.id)) ?? null })),
  ];
  const lastStuck = blocked.filter((x) => x.at).sort((a, b) => b.at!.localeCompare(a.at!))[0];

  return {
    leads: { found: Number(count?.n ?? 0), verified, unsure: kept.length - verified, latest: leadLatest },
    // Every lead with an email address, split by the call on its website.
    tracks: { bad: kept.filter((b) => b.site_call === "bad").length, good: kept.filter((b) => b.site_call === "good").length, unknown: kept.filter((b) => !b.site_call).length },
    built: { n: Number(site?.built ?? 0), building: Number(site?.building ?? 0), checking: Number(site?.checking ?? 0), latest: lastBuilt && { ...lastBuilt, text: `${lastBuilt.name}, built` } },
    passed: { n: passed.length, needYes: passed.filter((b) => !b.ok_to_send).length, demos: split.go.length - passed.length, latest: lastPassed && { ...lastPassed, text: `${lastPassed.name}, passed` } },
    sent: {
      today: recent.filter((r) => day(r.at) === nyDate()).length,
      total: Number(total?.n ?? 0),
      /** Places used today. Null when the count can't be read, and then nothing is sent. */
      used,
      limit: dailyLimit(),
      next: next && `Goes up to ${next.max} on ${fmtDate(next.from)}`,
      latest: lastSent && { ...lastSent, text: `${lastSent.name}, ${lastSent.type === "followup_sent" ? "follow up" : "first email"}` },
    },
    replies: { n: Number(replies?.n ?? 0), checked: s.last_inbox_check || null, latest: lastReply && { ...lastReply, text: `${lastReply.name}, wrote back` } },
    blocked: { list: blocked, latest: lastStuck ? { id: lastStuck.id, at: lastStuck.at, text: `${lastStuck.name}, ${split.held.some(({ b }) => b.id === lastStuck.id) ? "held back" : "can't be emailed"}` } : null },
    /** Everything finished that can be emailed, for the list under the numbers. */
    waiting: split.go,
  };
}
export type HomeNumbers = Awaited<ReturnType<typeof homeNumbers>>;
