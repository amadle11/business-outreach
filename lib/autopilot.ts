import { all, logEvent, one } from "./db";
import { emailOwners, setStatus } from "./businesses";
import { inBriefWindow, inSendWindow, isBriefDay, isWeekday, nyDate, nyParts, onHold, whenItSends } from "./clock";
import { checkEmail } from "./email-gate";
import { LEAN, readySplit } from "./ready";
import { notifySelf, sendApproved, type SendSummary } from "./send";
import { appUrl, getSettings, setSetting, setupProblems } from "./settings";
import { BATCH, MAX_WEEK, weekBatch } from "./batch";
import { previewUrl, escapeHtml } from "./template";
import { approveAllLink, decisionLink } from "./sign";
import { parseJson, type Business } from "./types";

// Autopilot runs outreach for you. Email only, and nothing goes out without your OK.
//   ~5 AM weekdays   search for new leads (only ones with an email address can be picked)
//   Mondays          pick the week's batch of 5; samples get built and quality-checked, and one that keeps failing is
//                    replaced by the next lead. The morning check puts one line in the shared log when the batch is ready,
//                    and you review it in the app. No brief email goes out by itself (Anthony, Dec 24 2026).
//   hourly           check Gmail and ping you about replies; send the samples you approved (weekdays 9 AM to 5 PM)
// Nothing at all is sent to a business before Jan 5, 2027 (lib/clock.ts).

export { inBriefWindow, inSendWindow, isBriefDay, isWeekday, nyDate, nyParts };

export async function autopilotOn() {
  return (await getSettings()).autopilot === "1";
}

/** Queue the week's batch, or the replacements it still needs. Outreach is email only, so only leads with an email address, most outdated first. */
export async function autoPick(): Promise<{ picked: string[] }> {
  const s = await getSettings();
  // Once a day is enough, and this runs hourly.
  if (s.autopilot !== "1" || !isWeekday() || nyParts().hour < 5 || s.last_pick_date === nyDate()) return { picked: [] };
  await setSetting("last_pick_date", nyDate());
  const w = await weekBatch();
  // Held-back samples get a replacement, up to MAX_WEEK builds, so a bad week can't run up the bill.
  const n = Math.min(BATCH - (w.picked - w.held), MAX_WEEK - w.picked);
  if (n <= 0) return { picked: [] };
  const pool = await all<Business>(
    `SELECT ${LEAN} FROM businesses WHERE status='new' AND is_sample=0 AND email IS NOT NULL
       ORDER BY coalesce(site_score,0) DESC, coalesce(rating,0) * coalesce(review_count,0) DESC, id`,
  );
  // No point building for an address that can't be used.
  const rows: Business[] = [];
  const taken = await emailOwners();
  for (const b of pool) {
    if (rows.length >= n) break;
    if (!(await checkEmail(b, taken))) rows.push(b);
  }
  for (const b of rows) {
    await setStatus(b.id, "queued", "Autopilot picked this one; homepage queued to be built");
    await logEvent(b.id, "autopilot_pick", `Picked by autopilot (will email ${b.email} once you approve)`);
  }
  return { picked: rows.map((b) => b.name) };
}

/** Send the samples you approved, a few per call. Weekdays 9 AM to 5 PM New York time only, and never during the holiday hold. */
const PER_RUN = 4;
export async function autoSend(): Promise<(SendSummary & { more: boolean }) | { skipped: string; more: false }> {
  const s = await getSettings();
  if (s.autopilot !== "1") return { skipped: "autopilot off", more: false };
  if (!inSendWindow()) return { skipped: onHold() ? "holiday hold until January 5" : "outside weekday 9-5", more: false };
  const due = (await readySplit()).go.filter((b) => b.ok_to_send);
  if (!due.length) return { skipped: "nothing approved", more: false };
  const r = await sendApproved(due.slice(0, PER_RUN).map((b) => b.id));
  return { ...r, more: due.length > PER_RUN && r.errors.length === 0 };
}

const btn = (href: string, label: string, dark: boolean) =>
  `<a href="${href}" style="display:inline-block;padding:11px 16px;border-radius:8px;font-weight:600;font-size:15px;text-decoration:none;${
    dark ? "background:#111;color:#fff" : "background:#fff;color:#111;border:1px solid #ccc"
  }">${label}</a>`;

/** The brief, sent only when it's asked for (the resend-brief job). */
export async function sendBrief() {
  const m = await summaryText();
  try {
    const id = await notifySelf(m.subject, m.text, m.html);
    await setSetting("last_brief_date", nyDate());
    await setSetting("last_brief_msgid", id || "");
    await setSetting("last_brief_error", "");
  } catch (e) {
    // Kept so the next hourly try and the morning check can see why it failed.
    await setSetting("last_brief_error", `${new Date().toISOString()} ${String(e)}`.slice(0, 500));
    throw e;
  }
}

/** True once today's brief went out, so late or repeated runs never send a second one. */
export async function briefSentToday() {
  return (await getSettings()).last_brief_date === nyDate();
}

export async function summaryText() {
  const s = await getSettings();
  const live = s.live_sending === "1";
  const app = appUrl();
  const { go, out: leftOut } = await readySplit();
  const toApprove = go.filter((b) => !b.ok_to_send);
  const waitingToSend = (await one<{ n: number }>(
    "SELECT count(*) AS n FROM businesses WHERE status='approved' AND ok_to_send=1 AND is_sample=0",
  ))?.n ?? 0;
  const held = await all<Business>(
    `SELECT ${LEAN} FROM businesses WHERE status='approved' AND qa_status='failed' AND is_sample=0 ORDER BY qa_at DESC`,
  );
  // Still not built or checked after a day: something is broken, so say so.
  const late = await all<Business>(
    `SELECT ${LEAN} FROM businesses WHERE is_sample=0 AND updated_at < datetime('now','-24 hours')
       AND (status='queued' OR (status='approved' AND qa_status IS NULL)) ORDER BY updated_at`,
  );
  const replies = await all<Business>("SELECT * FROM businesses WHERE needs_response=1 ORDER BY last_reply_at DESC");
  const building = (await one<{ n: number }>(
    "SELECT count(*) AS n FROM businesses WHERE is_sample=0 AND (status='queued' OR (status='approved' AND qa_status IS NULL))",
  ))?.n ?? 0;
  const pool = (await one<{ n: number }>(
    "SELECT count(*) AS n FROM businesses WHERE status='new' AND is_sample=0 AND email IS NOT NULL",
  ))?.n ?? 0;
  const p = (await one<{ week: number; total: number; opened: number; replied: number; won: number }>(
    `SELECT
      (SELECT count(*) FROM events WHERE type='email_sent' AND created_at > datetime('now','-7 days')) AS week,
      (SELECT count(*) FROM businesses WHERE is_sample=0 AND contacted_at IS NOT NULL) AS total,
      (SELECT count(*) FROM businesses WHERE is_sample=0 AND contacted_at IS NOT NULL AND views > 0) AS opened,
      (SELECT count(*) FROM businesses WHERE is_sample=0 AND last_reply_at IS NOT NULL) AS replied,
      (SELECT count(*) FROM businesses WHERE is_sample=0 AND status='won') AS won`,
  ))!;
  const emailProblem = live ? setupProblems(s).email[0] : undefined;

  const redesigns = await all<{ name: string }>("SELECT name FROM businesses WHERE redesign_note IS NOT NULL AND status='queued' ORDER BY id");
  // What each redesigned sample was sent back for, so you can see your note was followed.
  const redone = new Map(
    (await all<{ business_id: number; note: string; changed: string | null }>("SELECT business_id, note, changed FROM redesigns WHERE done_at IS NOT NULL ORDER BY id")).map((r) => [r.business_id, r]),
  );

  // The dashboard's own numbers (same queries as app/(admin)/page.tsx), so the brief never disagrees with the app.
  const today = new Date().toISOString().slice(0, 10);
  const byStatus = new Map(
    (await all<{ status: string; n: number }>("SELECT status, count(*) AS n FROM businesses GROUP BY status")).map((r) => [r.status, Number(r.n)]),
  );
  const dash = {
    recommended: byStatus.get("new") ?? 0,
    building: byStatus.get("queued") ?? 0,
    ready: byStatus.get("approved") ?? 0,
    calls: Number((await one<{ n: number }>("SELECT count(*) AS n FROM businesses WHERE status='to_call' AND (follow_up_at IS NULL OR follow_up_at <= ?)", [today]))?.n ?? 0),
    followUps: Number(
      (await one<{ n: number }>(
        `SELECT count(*) AS n FROM businesses WHERE follow_up_at IS NOT NULL AND follow_up_at <= ? AND status IN ('contacted','replied','talking')
           AND NOT (channel='email' AND followups_sent=0 AND ?='1' AND status='contacted')`,
        [today, s.followup_enabled],
      ))?.n ?? 0,
    ),
  };
  const checking = (await one<{ n: number }>(
    "SELECT count(*) AS n FROM businesses WHERE status='approved' AND qa_status IS NULL AND is_sample=0",
  ))?.n ?? 0;
  const newWithEmail = pool;

  // What to do: plain instructions, first thing in the email.
  const todo: string[] = [];
  if (toApprove.length)
    todo.push(
      `Look over the ${toApprove.length === 1 ? "new sample" : `${toApprove.length} new samples`} below and tap Approve, Redesign or Skip on each${toApprove.length > 1 ? ", or Approve all to take them together" : ""}. Redesign asks what to change and brings back a new version. Approved ones go out ${whenItSends()}.`,
    );
  if (replies.length)
    todo.push(
      `Answer ${replies.length === 1 ? "the reply" : `the ${replies.length} replies`} below in Gmail, like a normal email. The app notices when you've answered.`,
    );
  if (leftOut.length)
    todo.push(
      `${leftOut.length === 1 ? "1 good sample is" : `${leftOut.length} good samples are`} left out because of the address (listed below with the reason). Fix or add an address on the lead's page in the app and it joins the next batch.`,
    );
  if (dash.recommended)
    todo.push(
      `${dash.recommended} new ${dash.recommended === 1 ? "lead is" : "leads are"} in Recommended (${newWithEmail} with an email address). Autopilot builds samples for the ones with an email by itself; look over the rest in the app if you want to call them.`,
    );
  if (dash.calls) todo.push(`${dash.calls} ${dash.calls === 1 ? "call" : "calls"} on your list.`);
  if (dash.followUps) todo.push(`${dash.followUps} ${dash.followUps === 1 ? "follow-up is" : "follow-ups are"} due.`);
  if (emailProblem) todo.push(`Fix this so emails can go out: ${emailProblem}.`);
  if (!live) todo.push("Practice mode is on, so approved samples come to you as test emails instead of the business. Turn on Live in Settings when you're ready.");
  // Stuck samples are never reported as "nothing to do".
  const stuck = held.length + late.length;
  const why = (b: Business) => (b.qa_status === "failed" ? b.qa_notes || "failed the quality check" : b.build_error || "still not built after a day").slice(0, 300);
  if (stuck)
    todo.push(
      `${stuck === 1 ? "1 sample is" : `${stuck} samples are`} stuck and can't be sent (reasons below). Nothing for you to fix: Claude looks at these.`,
    );
  if (!todo.length && !building && !pool && !waitingToSend)
    todo.push("No samples are being built: there are no leads with an email address left. The next weekday search looks for more.");
  if (!todo.length && checking)
    todo.push(`${checking === 1 ? "1 sample is" : `${checking} samples are`} built and in the quality check. You'll get ${checking === 1 ? "it" : "them"} to approve once ${checking === 1 ? "it passes" : "they pass"}.`);
  // Only when the dashboard has nothing waiting either.
  if (!todo.length) todo.push("Nothing this week. The next samples are being built, and you'll get an email if anyone replies.");

  const progress = [
    `${p.week} emailed this week, ${p.total} in total`,
    `${p.opened} opened their sample`,
    `${p.replied} replied`,
    `${p.won} won`,
  ];
  const inApp = `In the app now: ${dash.recommended} recommended, ${dash.building} building, ${dash.ready} ready${dash.ready ? ` (${toApprove.length} to approve, ${waitingToSend} approved, ${checking} in the quality check, ${held.length} held back, ${leftOut.length} left out for the address)` : ""}, ${dash.calls} calls today, ${dash.followUps} follow-ups due.`;
  const pipeline = [
    inApp,
    building ? `${building} ${building === 1 ? "sample is" : "samples are"} being built or checked.` : "",
    redesigns.length ? `Being redesigned from your notes: ${redesigns.map((r) => r.name).join(", ")}.` : "",
    waitingToSend ? `${waitingToSend} approved and waiting for the next send window.` : "",
    `${pool} new leads with an email address in the queue.`,
  ].filter(Boolean);

  // ----- plain text -----
  const T: string[] = ["WHAT TO DO THIS WEEK", ...todo.map((x, i) => `${i + 1}. ${x}`)];
  if (toApprove.length) {
    T.push("", `SAMPLES TO APPROVE (${toApprove.length})`);
    for (const b of toApprove)
      T.push(`- ${b.name}, ${b.city ?? ""} (to ${b.email})`, `  Score: ${b.qa_score}/10`, `  See it: ${previewUrl(b)}`, ...(redone.has(b.id) ? [`  You asked: ${redone.get(b.id)!.note}`, `  What changed: ${redone.get(b.id)!.changed}`] : []), `  Approve: ${decisionLink(app, b, "approve")}`, `  Redesign: ${decisionLink(app, b, "redesign")}`, `  Skip: ${decisionLink(app, b, "skip")}`);
    T.push("", `Approve all ${toApprove.length}: ${approveAllLink(app)}`);
  }
  if (leftOut.length) T.push("", `LEFT OUT (${leftOut.length}, not part of Approve all)`, ...leftOut.map(({ b, issue }) => `- ${b.name}: ${issue.reason}. See it: ${previewUrl(b)}`));
  if (replies.length) {
    T.push("", `REPLIES (${replies.length})`);
    for (const b of replies) T.push(`- ${b.name}: "${(b.last_reply_snippet ?? "").slice(0, 160)}"`);
  }
  T.push("", "PROGRESS", ...progress.map((x) => `- ${x}`), ...pipeline.map((x) => `- ${x}`));
  if (stuck) T.push("", `STUCK (${stuck}, won't be sent)`, ...[...held, ...late].map((b) => `- ${b.name}: ${why(b)}`));
  T.push("", `Open Website Sales: ${app}/`);

  // ----- HTML -----
  const h = escapeHtml;
  const sec = (title: string, inner: string) =>
    `<h2 style="font-size:13px;letter-spacing:.02em;color:#666;font-weight:600;margin:30px 0 10px">${title}</h2>${inner}`;
  const cards = toApprove
    .map((b) => {
      const issues = parseJson<string[]>(b.site_issues, []).slice(0, 2);
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border:1px solid #e5e5e5;border-radius:12px;margin:0 0 14px"><tr>
<td style="width:150px;padding:12px;vertical-align:top"><a href="${previewUrl(b)}"><img src="${app}/api/sample-shot?t=${b.token}&kind=mobile" width="140" alt="Phone preview of ${h(b.name)}" style="display:block;width:140px;border-radius:8px;border:1px solid #eee"></a></td>
<td style="padding:14px 14px 14px 4px;vertical-align:top">
<div style="font-size:17px;font-weight:700;color:#111;margin:0 0 3px">${h(b.name)}</div>
<div style="font-size:14px;color:#555;margin:0 0 10px">${h(b.category ?? "Business")} in ${h(b.city ?? "")}. Scored ${b.qa_score}/10.</div>
${issues.length ? `<div style="font-size:13px;color:#555;margin:0 0 10px">Their site now: ${h(issues.join(". "))}.</div>` : ""}
<div style="font-size:13px;color:#555;margin:0 0 14px">Goes to ${h(b.email!)}. <a href="${previewUrl(b)}" style="color:#1a56db">Open the sample</a></div>
${redone.has(b.id) ? `<div style="font-size:13px;color:#555;margin:0 0 14px"><b style="color:#111">You asked:</b> ${h(redone.get(b.id)!.note)}<br><b style="color:#111">What changed:</b> ${h(redone.get(b.id)!.changed ?? "")}</div>` : ""}
${btn(decisionLink(app, b, "approve"), "Approve", true)}&nbsp;&nbsp;${btn(decisionLink(app, b, "redesign"), "Redesign", false)}&nbsp;&nbsp;${btn(decisionLink(app, b, "skip"), "Skip", false)}
</td></tr></table>`;
    })
    .join("");
  const H = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:600px;color:#111;font-size:15px;line-height:1.5">
<div style="background:#f4f6f8;border-radius:12px;padding:18px 20px">
<div style="font-size:18px;font-weight:700;margin:0 0 8px">What to do this week</div>
<ol style="margin:0;padding-left:20px">${todo.map((x) => `<li style="margin:0 0 6px">${h(x)}</li>`).join("")}</ol>
</div>
${toApprove.length ? sec(`Samples to approve (${toApprove.length})`, `<div style="margin:0 0 16px">${btn(approveAllLink(app), `Approve all ${toApprove.length}`, true)}<div style="font-size:13px;color:#555;margin:8px 0 0">Opens the list so you can check it, then one tap approves them. They go out ${h(whenItSends())}.</div></div>${cards}`) : ""}
${leftOut.length ? sec(`Left out (${leftOut.length}, not part of Approve all)`, leftOut.map(({ b, issue }) => `<p style="margin:0 0 10px;color:#555"><a href="${app}/leads/${b.id}" style="color:#111;font-weight:600">${h(b.name)}</a><br>${h(issue.reason[0].toUpperCase() + issue.reason.slice(1))}. <a href="${previewUrl(b)}" style="color:#1a56db">See the sample</a></p>`).join("")) : ""}
${replies.length ? sec(`Replies (${replies.length})`, replies.map((b) => `<p style="margin:0 0 12px"><b>${h(b.name)}</b>${b.phone ? `, ${h(b.phone)}` : ""}<br><span style="color:#444">"${h((b.last_reply_snippet ?? "").slice(0, 220))}"</span><br><a href="${app}/leads/${b.id}" style="color:#1a56db">Open in the app</a></p>`).join("")) : ""}
${sec("Progress", `<p style="margin:0 0 6px">${progress.map(h).join("<br>")}</p><p style="margin:10px 0 0;color:#555">${pipeline.map(h).join("<br>")}</p>`)}
${stuck ? sec(`Stuck (${stuck}, won't be sent)`, [...held, ...late].map((b) => `<p style="margin:0 0 10px;color:#555"><b style="color:#111">${h(b.name)}</b><br>${h(why(b))}</p>`).join("")) : ""}
<p style="margin:30px 0 0"><a href="${app}/" style="color:#1a56db">Open Website Sales</a></p>
</div>`;

  const bits = [
    toApprove.length && `${toApprove.length} to approve`,
    replies.length && `${replies.length} ${replies.length === 1 ? "reply" : "replies"}`,
    stuck && `${stuck} stuck`,
    leftOut.length && `${leftOut.length} left out`,
    dash.recommended && `${dash.recommended} new ${dash.recommended === 1 ? "lead" : "leads"}`,
  ].filter(Boolean);
  return {
    subject: `Website Sales: ${bits.length ? bits.join(", ") : "nothing needed this week"}`,
    text: T.join("\n"),
    html: H,
  };
}

/** Sent right away when the hourly Gmail check finds a reply. */
export async function pingReplies(ids: number[]) {
  if (!ids.length) return;
  const rows = await all<Business>(`SELECT * FROM businesses WHERE id IN (${ids.map(() => "?").join(",")})`, ids);
  const app = appUrl();
  await notifySelf(
    rows.length === 1 ? `${rows[0].name} replied` : `${rows.length} businesses replied`,
    "What to do: answer them in Gmail, like a normal email. The app notices when you've answered.\n\n" +
      rows
        .map((b) => `${b.name}${b.phone ? `, ${b.phone}` : ""} wrote:\n"${b.last_reply_snippet ?? ""}"\n${app}/leads/${b.id}`)
        .join("\n\n"),
  );
}
