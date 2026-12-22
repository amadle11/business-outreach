import { emailProblem as addressProblem } from "./audit";
import { all, logEvent, one } from "./db";
import { emailTakenBy, setStatus } from "./businesses";
import { notifySelf, sendApproved, type SendSummary } from "./send";
import { appUrl, getSettings, setSetting, setupProblems } from "./settings";
import { previewUrl, escapeHtml } from "./template";
import { decisionLink } from "./sign";
import { parseJson, type Business } from "./types";

// Autopilot runs outreach for you. Email only, and nothing goes out without your OK.
//   ~5 AM weekdays   search for new leads (only ones with an email address can be picked)
//   ~7:45 AM daily   pick today's leads (weekdays), then email you the brief: what to do, samples to approve, progress
//   during the day   build each sample, then quality-check it on a computer and a phone (held back if it fails)
//   hourly           check Gmail and ping you about replies; send the samples you approved (weekdays 9 AM to 5 PM)

export function nyParts(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { day: p.weekday as string, hour: Number(p.hour) % 24 };
}
export function isWeekday(d = new Date()) {
  return !["Sat", "Sun"].includes(nyParts(d).day);
}
export function inSendWindow(d = new Date()) {
  const { hour } = nyParts(d);
  return isWeekday(d) && hour >= 9 && hour < 17;
}

export async function autopilotOn() {
  return (await getSettings()).autopilot === "1";
}

/** Queue today's builds. Outreach is email only, so only leads with an email address, most outdated first. */
export async function autoPick(): Promise<{ picked: string[] }> {
  const s = await getSettings();
  if (s.autopilot !== "1" || !isWeekday()) return { picked: [] };
  const want = Math.max(0, Math.min(25, Number(s.daily_builds) || 5));
  const already = (await one<{ n: number }>(
    "SELECT count(*) AS n FROM events WHERE type='autopilot_pick' AND date(created_at)=date('now')",
  ))?.n ?? 0;
  const n = want - Number(already);
  if (n <= 0) return { picked: [] };
  const rows = await all<Business>(
    `SELECT * FROM businesses WHERE status='new' AND is_sample=0 AND email IS NOT NULL
       ORDER BY coalesce(site_score,0) DESC, coalesce(rating,0) * coalesce(review_count,0) DESC, id
       LIMIT ?`,
    [n],
  );
  for (const b of rows) {
    await setStatus(b.id, "queued", "Autopilot picked this one; homepage queued to be built");
    await logEvent(b.id, "autopilot_pick", `Picked by autopilot (will email ${b.email} once you approve)`);
  }
  return { picked: rows.map((b) => b.name) };
}

/** Send the samples you approved. Weekdays 9 AM to 5 PM New York time only. */
export async function autoSend(): Promise<(SendSummary & { more: boolean }) | { skipped: string; more: false }> {
  const s = await getSettings();
  if (s.autopilot !== "1") return { skipped: "autopilot off", more: false };
  if (!inSendWindow()) return { skipped: "outside weekday 9-5", more: false };
  const due = await all<Business>(
    `SELECT * FROM businesses WHERE status='approved' AND ok_to_send=1 AND qa_status='passed'
       AND email IS NOT NULL AND is_sample=0 ORDER BY id`,
  );
  if (!due.length) return { skipped: "nothing approved", more: false };
  const r = await sendApproved(due.slice(0, 8).map((b) => b.id));
  return { ...r, more: due.length > 8 && r.errors.length === 0 };
}

const btn = (href: string, label: string, dark: boolean) =>
  `<a href="${href}" style="display:inline-block;padding:11px 20px;border-radius:8px;font-weight:600;font-size:15px;text-decoration:none;${
    dark ? "background:#111;color:#fff" : "background:#fff;color:#111;border:1px solid #ccc"
  }">${label}</a>`;

/** The daily brief. With autopilot on it comes every morning, so you know it ran. */
export async function dailySummary(picked: string[]) {
  const m = await summaryText(picked);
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

/** The brief only goes out between 7 AM and 9 PM New York time (a late GitHub run once sent it at 1 AM). */
export function inBriefWindow(d = new Date()) {
  const { hour } = nyParts(d);
  return hour >= 7 && hour < 21;
}

/** Today's date in New York, as YYYY-MM-DD. */
export function nyDate(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
}

/** True once today's brief went out, so late or repeated runs never send a second one. */
export async function briefSentToday() {
  return (await getSettings()).last_brief_date === nyDate();
}

export async function summaryText(picked: string[]) {
  const s = await getSettings();
  const live = s.live_sending === "1";
  const app = appUrl();
  const passedWithEmail = await all<Business>(
    `SELECT * FROM businesses WHERE status='approved' AND qa_status='passed' AND ok_to_send=0
       AND email IS NOT NULL AND is_sample=0 ORDER BY custom_built_at, id LIMIT 15`,
  );
  // A wrong or broken address gets no Approve button: it's listed to fix first (Muse, Dec 22).
  // Two leads with the same address: it may not be this one's (another session's check, Dec 22).
  const shared = new Map<number, string>();
  for (const b of passedWithEmail) {
    const other = b.email_note === "entered by you" ? null : await emailTakenBy(b.email!, b.id);
    if (other) shared.set(b.id, other);
  }

  const problemOf = (b: Business) => addressProblem(b) ?? (shared.has(b.id) ? `${shared.get(b.id)} has the same address, so it may not be ${b.name}'s` : null);
  const badAddress = passedWithEmail.filter((b) => problemOf(b));
  const toApprove = passedWithEmail.filter((b) => !problemOf(b));
  const waitingToSend = (await one<{ n: number }>(
    "SELECT count(*) AS n FROM businesses WHERE status='approved' AND ok_to_send=1 AND is_sample=0",
  ))?.n ?? 0;
  const held = await all<Business>(
    "SELECT * FROM businesses WHERE status='approved' AND qa_status='failed' AND is_sample=0 ORDER BY qa_at DESC",
  );
  // Picked more than a day ago and still not built or checked: something is broken, so say so.
  const late = await all<Business>(
    `SELECT * FROM businesses WHERE is_sample=0 AND updated_at < datetime('now','-24 hours')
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
  // Ready samples that passed but have no email: they can't be emailed, so say so by name.
  const noEmail = await all<Business>(
    "SELECT * FROM businesses WHERE status='approved' AND qa_status='passed' AND email IS NULL AND is_sample=0 ORDER BY id",
  );
  const checking = (await one<{ n: number }>(
    "SELECT count(*) AS n FROM businesses WHERE status='approved' AND qa_status IS NULL AND is_sample=0",
  ))?.n ?? 0;
  const newWithEmail = pool;

  // What to do today: plain instructions, first thing in the email.
  const todo: string[] = [];
  if (toApprove.length)
    todo.push(
      `Look over the ${toApprove.length === 1 ? "new sample" : `${toApprove.length} new samples`} below and tap Approve or Skip on each. It takes about 2 minutes. Approved ones are emailed to the business within the hour${isWeekday() ? "" : " on Monday"} (weekdays, 9 AM to 5 PM).`,
    );
  if (replies.length)
    todo.push(
      `Answer ${replies.length === 1 ? "the reply" : `the ${replies.length} replies`} below in Gmail, like a normal email. The app notices when you've answered.`,
    );
  if (badAddress.length)
    todo.push(
      `Fix ${badAddress.length === 1 ? "1 email address" : `${badAddress.length} email addresses`} before ${badAddress.length === 1 ? "that sample" : "those samples"} can be approved: ${badAddress.map((b) => `${b.name} (${problemOf(b)})`).join("; ")}. Type the right address on the lead's page in the app and it shows up here to approve.`,
    );
  if (noEmail.length)
    todo.push(
      `${noEmail.length === 1 ? "1 ready sample has" : `${noEmail.length} ready samples have`} no email address, so ${noEmail.length === 1 ? "it" : "they"} can't be emailed: ${noEmail.map((b) => `${b.name} (${b.email_note || "the email finder hasn't checked it yet"})`).join("; ")}. If you know an address, add it on the lead's page in the app.`,
    );
  if (dash.recommended)
    todo.push(
      `${dash.recommended} new ${dash.recommended === 1 ? "lead is" : "leads are"} in Recommended (${newWithEmail} with an email address). Autopilot builds samples for the ones with an email by itself; look over the rest in the app if you want to call them.`,
    );
  if (dash.calls) todo.push(`${dash.calls} ${dash.calls === 1 ? "call" : "calls"} on your list for today.`);
  if (dash.followUps) todo.push(`${dash.followUps} ${dash.followUps === 1 ? "follow-up is" : "follow-ups are"} due.`);
  if (emailProblem) todo.push(`Fix this so emails can go out: ${emailProblem}.`);
  if (!live) todo.push("Practice mode is on, so approved samples come to you as test emails instead of the business. Turn on Live in Settings when you're ready.");
  // Stuck samples are never reported as "nothing today".
  const stuck = held.length + late.length;
  const why = (b: Business) => (b.qa_status === "failed" ? b.qa_notes || "failed the quality check" : b.build_error || "still not built after a day").slice(0, 300);
  if (stuck)
    todo.push(
      `${stuck === 1 ? "1 sample is" : `${stuck} samples are`} stuck and can't be sent (reasons below). Nothing for you to fix: Claude's morning check looks at these.`,
    );
  if (!todo.length && !building && !pool && !waitingToSend)
    todo.push("No samples are being built: there are no leads with an email address left. The next weekday search looks for more.");
  if (!todo.length && checking)
    todo.push(`${checking === 1 ? "1 sample is" : `${checking} samples are`} built and in the quality check. You'll get ${checking === 1 ? "it" : "them"} to approve once ${checking === 1 ? "it passes" : "they pass"}.`);
  // Only when the dashboard has nothing waiting either.
  if (!todo.length) todo.push("Nothing today. Autopilot is building the next samples, and you'll get an email if anyone replies.");

  const progress = [
    `${p.week} emailed this week, ${p.total} in total`,
    `${p.opened} opened their sample`,
    `${p.replied} replied`,
    `${p.won} won`,
  ];
  const inApp = `In the app now: ${dash.recommended} recommended, ${dash.building} building, ${dash.ready} ready${dash.ready ? ` (${toApprove.length} to approve, ${waitingToSend} approved, ${checking} in the quality check, ${held.length} held back, ${noEmail.length} without an email${badAddress.length ? `, ${badAddress.length} with an address to fix` : ""})` : ""}, ${dash.calls} calls today, ${dash.followUps} follow-ups due.`;
  const pipeline = [
    inApp,
    picked.length ? `Building today: ${picked.join(", ")}.` : building ? `${building} samples being built and checked.` : "",
    waitingToSend ? `${waitingToSend} approved and waiting for the next send window.` : "",
    `${pool} new leads with an email address in the queue.`,
  ].filter(Boolean);

  // ----- plain text -----
  const T: string[] = ["WHAT TO DO TODAY", ...todo.map((x, i) => `${i + 1}. ${x}`)];
  if (toApprove.length) {
    T.push("", `SAMPLES TO APPROVE (${toApprove.length})`);
    for (const b of toApprove)
      T.push(`- ${b.name}, ${b.city ?? ""} (to ${b.email})`, `  See it: ${previewUrl(b)}`, `  Approve: ${decisionLink(app, b.id, "approve")}`, `  Skip: ${decisionLink(app, b.id, "skip")}`);
  }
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
<div style="font-size:14px;color:#555;margin:0 0 10px">${h(b.category ?? "Business")} in ${h(b.city ?? "")}</div>
${issues.length ? `<div style="font-size:13px;color:#555;margin:0 0 10px">Their site now: ${h(issues.join(". "))}.</div>` : ""}
<div style="font-size:13px;color:#555;margin:0 0 14px">Goes to ${h(b.email!)}. <a href="${previewUrl(b)}" style="color:#1a56db">Open the sample</a></div>
${btn(decisionLink(app, b.id, "approve"), "Approve", true)}&nbsp;&nbsp;${btn(decisionLink(app, b.id, "skip"), "Skip", false)}
</td></tr></table>`;
    })
    .join("");
  const H = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:600px;color:#111;font-size:15px;line-height:1.5">
<div style="background:#f4f6f8;border-radius:12px;padding:18px 20px">
<div style="font-size:18px;font-weight:700;margin:0 0 8px">What to do today</div>
<ol style="margin:0;padding-left:20px">${todo.map((x) => `<li style="margin:0 0 6px">${h(x)}</li>`).join("")}</ol>
</div>
${toApprove.length ? sec(`Samples to approve (${toApprove.length})`, cards) : ""}
${replies.length ? sec(`Replies (${replies.length})`, replies.map((b) => `<p style="margin:0 0 12px"><b>${h(b.name)}</b>${b.phone ? `, ${h(b.phone)}` : ""}<br><span style="color:#444">"${h((b.last_reply_snippet ?? "").slice(0, 220))}"</span><br><a href="${app}/leads/${b.id}" style="color:#1a56db">Open in the app</a></p>`).join("")) : ""}
${sec("Progress", `<p style="margin:0 0 6px">${progress.map(h).join("<br>")}</p><p style="margin:10px 0 0;color:#555">${pipeline.map(h).join("<br>")}</p>`)}
${stuck ? sec(`Stuck (${stuck}, won't be sent)`, [...held, ...late].map((b) => `<p style="margin:0 0 10px;color:#555"><b style="color:#111">${h(b.name)}</b><br>${h(why(b))}</p>`).join("")) : ""}
<p style="margin:30px 0 0"><a href="${app}/" style="color:#1a56db">Open Website Sales</a></p>
</div>`;

  const bits = [
    toApprove.length && `${toApprove.length} to approve`,
    replies.length && `${replies.length} ${replies.length === 1 ? "reply" : "replies"}`,
    stuck && `${stuck} stuck`,
    badAddress.length && `${badAddress.length} ${badAddress.length === 1 ? "address" : "addresses"} to fix`,
    noEmail.length && `${noEmail.length} ready without an email`,
    dash.recommended && `${dash.recommended} new ${dash.recommended === 1 ? "lead" : "leads"}`,
  ].filter(Boolean);
  return {
    subject: `Website Sales: ${bits.length ? bits.join(", ") : "nothing needed today"}`,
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
