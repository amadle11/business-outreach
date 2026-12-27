import { weekBatch } from "./batch";
import { emailOwner } from "./audit";
import { checkEmail, cleanEmail, SEEN_ON_SITE } from "./email-gate";
import { LEAN, PASS_SCORE, readySplit } from "./ready";
import { randomToken, slugify } from "./ids";
import { IS_SITE } from "./tracks";
import type { Print } from "./uniqueness";
import { emailTakenBy } from "./businesses";
import { ensurePhotos } from "./places";
import { all, batch, eventStmt, logEvent, one, run } from "./db";
import { currentRules } from "./redesigns";
import type { Business } from "./types";

// Database side of the GitHub worker. The worker calls these through /api/worker so it only needs CRON_SECRET.

export const MAX_BUILD_ATTEMPTS = 3;
/** The worker on GitHub checks this first, so it never builds against an older app that handles samples differently. */
export const WORKER_API = 2;

/**
 * Two leads with one phone number are one place under an old and a new name: Surfside West Diner became Crestwood
 * Diner in 2025 and Google still lists both. A build costs real money, so the second one waits for a person.
 */
export async function holdTwins(onlyId: number | null = null) {
  const twins = await all<{ id: number; other: string }>(
    `SELECT b.id, o.name AS other FROM businesses b JOIN businesses o ON o.phone=b.phone AND o.id<>b.id
      WHERE b.status='queued' AND b.phone IS NOT NULL AND b.phone<>'' AND o.custom_html IS NOT NULL AND o.is_sample=0 ${onlyId ? "AND b.id=" + Number(onlyId) : ""} GROUP BY b.id`,
  );
  for (const t of twins) await failBuild(t.id, MAX_BUILD_ATTEMPTS, `same phone number as ${t.other}, which already has a sample. Probably the same place under an old name`);
  return twins.length;
}

export async function pendingJobs(onlyId: number | null, buildLimit: number) {
  const only = onlyId ? "AND id=" + Number(onlyId) : "";
  const shots = await all<Business>(
    `SELECT * FROM businesses b WHERE lead_type='outdated' AND listed_website IS NOT NULL
       AND status IN ('new','queued','approved') ${only}
       AND NOT EXISTS (SELECT 1 FROM shots s WHERE s.business_id=b.id) ORDER BY id LIMIT 25`,
  );
  if (buildLimit > 0) await holdTwins(onlyId);
  const builds = await all<Business>(
    `SELECT * FROM businesses WHERE status='queued' AND ${IS_SITE} ${only} ORDER BY updated_at, id LIMIT ?`,
    [buildLimit],
  );
  // Built samples that haven't been through the quality check yet.
  const qa = await all<Business>(
    `SELECT * FROM businesses WHERE status='approved' AND qa_status IS NULL AND custom_html IS NOT NULL AND is_sample=0 AND ${IS_SITE} ${only} ORDER BY id LIMIT 10`,
  );
  // Leads with a website but no email: the worker reads their site in a real browser (pages built by scripts,
  // contact pages, hidden addresses). Built samples first, then the newest leads; each one again after 14 days.
  // A saved address that was never matched to their website gets looked at once too.
  const emails = await all<Business>(
    `SELECT * FROM businesses WHERE (email IS NULL OR (email_checked_at IS NULL AND email_confirmed=0)) AND listed_website IS NOT NULL AND is_sample=0
       AND status IN ('approved','queued','new') ${only}
       AND (email_checked_at IS NULL OR email_checked_at < datetime('now','-14 days'))
     ORDER BY status='approved' DESC, status='queued' DESC, id DESC LIMIT ?`,
    [EMAIL_LIMIT],
  );
  const strip = (b: Business) => ({ ...b, custom_html: null });
  const withPhotos = await Promise.all(builds.map((b) => ensurePhotos(b)));
  return { shots: shots.map(strip), builds: withPhotos.map(strip), qa: qa.map(strip), emails: emails.map(strip) };
}

export const EMAIL_LIMIT = 30;

/** What a sample looked like before it was sent back, and its page. */
export async function before(id: number) {
  const rows = await all<{ kind: string; data: string }>("SELECT kind, data FROM shots WHERE business_id=? AND kind LIKE 'before_%'", [id]);
  const get = (k: string) => rows.find((r) => r.kind === k)?.data ?? null;
  return { desktop: get("before_desktop"), phone: get("before_mobile"), html: get("before_html") };
}
export { currentRules };

/** Every built sample, with what the uniqueness check needs. */
export async function samplePrints(): Promise<{ id: number; name: string; brief: string | null; print: Print | null }[]> {
  const rows = await all<{ id: number; name: string; design_brief: string | null; design_print: string | null }>(
    "SELECT id, name, design_brief, design_print FROM businesses WHERE custom_html IS NOT NULL AND is_sample=0 ORDER BY id",
  );
  return rows.map((r) => ({ id: r.id, name: r.name, brief: r.design_brief, print: r.design_print ? (JSON.parse(r.design_print) as Print) : null }));
}

/** The email finder's result. A found address never replaces one that's already there. */
export async function saveEmail(id: number, email: string | null, note: string) {
  const tidy = cleanEmail(email);
  let clean = tidy && /^[^@\s]+@[^@\s]+\.[a-z]{2,10}$/i.test(tidy) ? tidy : null;
  const had = (await one<{ email: string | null }>("SELECT email FROM businesses WHERE id=?", [id]))?.email?.toLowerCase();
  // The saved address wasn't the one on their site: keep it, but say so (it then needs your OK).
  if (had && clean !== had && SEEN_ON_SITE.test(note)) note = "a different address is on their website";
  const other = clean ? await emailTakenBy(clean, id) : null;
  if (other) {
    clean = null;
    note = `the only address found is already on another lead (${other}), so it may not be theirs`;
  }
  const res = await run(
    `UPDATE businesses SET email=COALESCE(email, ?), email_note=?, email_checked_at=datetime('now'), updated_at=datetime('now')
       WHERE id=?`,
    [clean, note.slice(0, 300), id],
  );
  if (res.rowsAffected && clean) await logEvent(id, "edit", `Email found: ${note.slice(0, 200)}`);
}

export async function saveShot(id: number, kind: string, data: string) {
  await run(
    "INSERT INTO shots (business_id, kind, data) VALUES (?,?,?) ON CONFLICT(business_id, kind) DO UPDATE SET data=excluded.data, created_at=datetime('now')",
    [id, kind, data],
  );
}

export async function saveBuild(id: number, html: string, notes: string, brief: string | null = null, seed = false) {
  // `seed`: a sample designed by hand in the repo. It goes through the same checks, but isn't redone automatically.
  const from = seed ? "status IN ('new','queued','approved')" : "status='queued'";
  const res = await run(
    `UPDATE businesses SET custom_html=?, custom_built_at=strftime('%Y-%m-%d %H:%M:%f','now'), build_notes=?, design_brief=?, design_print=NULL, build_error=NULL,
       build_attempts=CASE WHEN ? THEN ${MAX_BUILD_ATTEMPTS} ELSE build_attempts END,
       qa_status=NULL, qa_notes=NULL, qa_score=NULL, ok_to_send=0, status='approved', redesign_note=CASE WHEN ? THEN NULL ELSE redesign_note END, updated_at=datetime('now') WHERE id=? AND ${from}`,
    [html, notes, brief, seed ? 1 : 0, seed ? 1 : 0, id],
  );
  if (res.rowsAffected) await logEvent(id, "status", "Sample built, waiting for the quality check");
  // Hand-made designs count toward the week's batch, so no five extra are built on top of them.
  if (res.rowsAffected && seed) await logEvent(id, "autopilot_pick", "In this week's batch (designed by hand)");
  return res.rowsAffected > 0;
}

/** There is no stand-in design any more: a lead whose build keeps failing is held back with the reason. */
export async function failBuild(id: number, attempts: number, msg: string) {
  if (attempts >= MAX_BUILD_ATTEMPTS) {
    const note = `Couldn't be built after ${attempts} tries (${msg.slice(0, 300)})`;
    const res = await run(
      "UPDATE businesses SET build_attempts=?, build_error=?, custom_html=NULL, qa_status='failed', qa_notes=?, qa_score=NULL, qa_at=datetime('now'), ok_to_send=0, status='approved', updated_at=datetime('now') WHERE id=? AND status='queued'",
      [attempts, note, note, id],
    );
    if (res.rowsAffected) await logEvent(id, "qa", `Held back: ${note}`);
  } else {
    await run("UPDATE businesses SET build_attempts=?, build_error=?, updated_at=datetime('now') WHERE id=?", [attempts, msg.slice(0, 300), id]);
  }
}

/** A failed design, corrected from the checker's notes. It gets checked again before anything else happens. */
export async function saveRevision(id: number, html: string, notes: string) {
  const res = await run(
    "UPDATE businesses SET custom_html=?, custom_built_at=strftime('%Y-%m-%d %H:%M:%f','now'), design_print=NULL, qa_status=NULL, qa_score=NULL, qa_notes=?, ok_to_send=0, updated_at=datetime('now') WHERE id=? AND status='approved' AND custom_html IS NOT NULL",
    [html, notes.slice(0, 2000), id],
  );
  if (res.rowsAffected) await logEvent(id, "qa", `Didn't pass, fixed and checked again: ${notes.slice(0, 1500)}`);
}

/** Put every held-back sample back in line for a new build (after the builder or the check was fixed). */
export async function requeueHeld() {
  const rows = await all<{ id: number; name: string }>(
    "SELECT id, name FROM businesses WHERE status='approved' AND qa_status='failed' AND is_sample=0 AND email IS NOT NULL AND tracks LIKE 'sites%'",
  );
  await batch(
    rows.flatMap((b) => [
      { sql: "UPDATE businesses SET status='queued', qa_status=NULL, qa_score=NULL, custom_html=NULL, design_print=NULL, build_attempts=0, build_error=NULL, updated_at=datetime('now') WHERE id=? AND status='approved'", args: [b.id] },
      eventStmt(b.id, "status", "Held-back sample queued to be built again"),
    ]),
  );
  return rows.map((b) => b.name);
}

/**
 * Full reset: deletes every built sample and everything made from it (page, notes, score, preview pictures,
 * approvals), and keeps every lead with its contact details, notes and history. Each lead gets a new web address,
 * so old brief links and old sample pages stop working. Leads you've already contacted are left alone.
 */
export async function resetSamples() {
  const open = "is_sample=0 AND status IN ('new','queued','approved')";
  const before = Number((await one<{ n: number }>("SELECT count(*) AS n FROM businesses WHERE is_sample=0"))?.n ?? 0);
  const built = await all<{ id: number; name: string }>(
    `SELECT id, name FROM businesses WHERE ${open} AND (custom_html IS NOT NULL OR custom_built_at IS NOT NULL OR status IN ('queued','approved')) ORDER BY id`,
  );
  const stmts = [{ sql: `DELETE FROM shots WHERE (kind LIKE 'sample_%' OR kind LIKE 'before_%') AND business_id IN (SELECT id FROM businesses WHERE ${open})`, args: [] as (string | number | null)[] }];
  for (const b of await all<{ id: number; name: string }>(`SELECT id, name FROM businesses WHERE ${open}`))
    stmts.push({ sql: "UPDATE businesses SET slug=?, token=? WHERE id=?", args: [`${slugify(b.name) || "business"}-${randomToken(5)}`, randomToken(10), b.id] });
  stmts.push({ sql: `UPDATE businesses SET custom_html=NULL, custom_built_at=NULL, build_notes=NULL, build_error=NULL, build_attempts=0, design_brief=NULL, design_print=NULL,
       qa_status=NULL, qa_notes=NULL, qa_at=NULL, qa_score=NULL, ok_to_send=0, redesign_note=NULL, status='new', updated_at=datetime('now') WHERE ${open}`, args: [] });
  for (const b of built) stmts.push(eventStmt(b.id, "status", "Sample deleted in the full reset; it gets rebuilt from scratch") as (typeof stmts)[number]);
  // One call, all or nothing: a half-finished reset can't happen.
  await batch(stmts);
  const after = Number((await one<{ n: number }>("SELECT count(*) AS n FROM businesses WHERE is_sample=0"))?.n ?? 0);
  return { deleted: built, leadsBefore: before, leadsAfter: after };
}

/** Queue chosen leads for a build. */
export async function queueBuilds(ids: number[]) {
  if (!ids.length) return [];
  const rows = await all<{ id: number; name: string }>(`SELECT id, name FROM businesses WHERE status='new' AND is_sample=0 AND email IS NOT NULL AND ${IS_SITE} AND id IN (${ids.map(() => "?").join(",")})`, ids);
  await batch(
    rows.flatMap((b) => [
      { sql: "UPDATE businesses SET status='queued', build_attempts=0, build_error=NULL, updated_at=datetime('now') WHERE id=?", args: [b.id] },
      eventStmt(b.id, "status", "Queued to be rebuilt from scratch"),
    ]),
  );
  return rows.map((b) => b.name);
}

/** Where every lead stands and why samples were held back. No contact details: this gets printed in GitHub's logs. */
export async function report(names: string[] = []) {
  const host = (u: string | null) => {
    try {
      return u ? new URL(/^https?:/.test(u) ? u : `http://${u}`).host.replace(/^www\./, "") : null;
    } catch {
      return null;
    }
  };
  // Never the address itself: GitHub's logs may be public. The domain is enough to tell it is theirs.
  const emailInfo = (b: Business) => {
    const d = b.email ? b.email.split("@")[1] : null;
    const h = host(b.listed_website);
    return { emailDomain: d, emailOwner: b.email ? emailOwner(b.email, b) : null, emailMatchesSite: !!(d && h && (h === d || h.endsWith("." + d) || d.endsWith("." + h))), website: h, emailNote: b.email_note, emailCheckedAt: b.email_checked_at };
  };
  const counts = Object.fromEntries(
    (await all<{ status: string; n: number }>("SELECT status, count(*) AS n FROM businesses GROUP BY status")).map((r) => [r.status, Number(r.n)]),
  );
  const ready = await all<Business>(`SELECT ${LEAN}, email_checked_at FROM businesses WHERE status='approved' ORDER BY id`);
  const split = await readySplit();
  const found = names.length
    ? await all<Business>(`SELECT * FROM businesses WHERE ${names.map(() => "lower(name) LIKE ?").join(" OR ")} ORDER BY id`, names.map((n) => `%${n.toLowerCase()}%`))
    : [];
  return {
    // The same numbers the dashboard shows (it counts every row, sample leads included).
    dashboard: { counts, ready: ready.map((b) => ({ id: b.id, name: b.name, isSample: !!b.is_sample, qa: b.qa_status, okToSend: b.ok_to_send, hasEmail: !!b.email, ...emailInfo(b) })) },
    // Never the address itself, here either.
    approveAll: { go: split.go.map((b) => b.name), leftOut: split.out.map(({ b, issue }) => ({ name: b.name, reason: issue.reason })), held: split.held.map(({ b, reason }) => ({ name: b.name, reason })) },
    // One line in the shared log says when it's ready; the morning check writes it.
    batch: await weekBatch(),
    redesigns: await all("SELECT b.name, r.note, r.created_at, r.done_at, r.changed FROM redesigns r JOIN businesses b ON b.id=r.business_id ORDER BY r.id DESC LIMIT 20"),
    learnedRules: await currentRules(),
    noEmailReasons: await all(
      `SELECT status, coalesce(email_note, CASE WHEN listed_website IS NULL THEN 'no website on their Google listing' ELSE 'not checked by the email finder yet' END) AS reason, count(*) AS n
         FROM businesses WHERE email IS NULL AND is_sample=0 AND status IN ('new','queued','approved') GROUP BY 1, 2 ORDER BY status, n DESC`,
    ),
    lookup: found.map((b) => ({ id: b.id, name: b.name, status: b.status, isSample: !!b.is_sample, category: b.category, city: b.city, hasEmail: !!b.email, custom: !!b.custom_html, qa: b.qa_status, updated: b.updated_at, ...emailInfo(b) })),
    // A lead that fits two tracks counts in both.
    byTrack: await all("SELECT tracks, status, count(*) AS n, sum(email IS NOT NULL) AS withEmail FROM businesses WHERE is_sample=0 AND status NOT IN ('modern_site','checking') GROUP BY 1, 2 ORDER BY 1, 3 DESC"),
    byStatus: await all("SELECT status, count(*) AS n, sum(email IS NOT NULL) AS withEmail FROM businesses WHERE is_sample=0 GROUP BY status ORDER BY n DESC"),
    batches: await all(
      `SELECT b.id, b.created_at, b.summary, sum(x.status='new') AS ready, sum(x.status!='modern_site' AND x.status!='checking') AS kept,
         sum(x.status!='modern_site' AND x.status!='checking' AND x.email IS NOT NULL) AS keptWithEmail
       FROM batches b LEFT JOIN businesses x ON x.batch_id=b.id GROUP BY b.id ORDER BY b.id DESC LIMIT 6`,
    ),
    samples: await all(
      `SELECT id, name, slug, category, profile, city, status, email IS NOT NULL AS hasEmail, custom_html IS NOT NULL AS custom, design_brief, qa_status, qa_score, qa_notes, qa_at, ok_to_send, build_error
       FROM businesses WHERE is_sample=0 AND (status IN ('queued','approved') OR custom_built_at IS NOT NULL) ORDER BY id`,
    ),
    newLeads: await all(
      "SELECT id, name, category, city, site_score, email IS NOT NULL AS hasEmail, batch_id FROM businesses WHERE is_sample=0 AND status='new' ORDER BY email IS NULL, site_score DESC LIMIT 60",
    ),
    checks: await all(
      "SELECT e.business_id, b.name, e.created_at, e.detail FROM events e JOIN businesses b ON b.id=e.business_id WHERE e.type='qa' ORDER BY e.id DESC LIMIT 40",
    ),
    settings: await all("SELECT key, value FROM settings WHERE key IN ('autopilot','live_sending','lead_types','weekly_lead_cap','ops_lane','last_weekly_done','last_pick_date')"),
  };
}

/** Result of the quality check. A pass needs the score and no hard failure; anything else is rebuilt once more, then held back. */
export async function saveQa(id: number, pass: boolean, notes: string, score: number | null = null, print: Print | null = null, changed: string | null = null) {
  const b = await one<Business>("SELECT * FROM businesses WHERE id=?", [id]);
  if (!b) return;
  const ok = pass && (score ?? 0) >= PASS_SCORE;
  // The print is kept either way it goes to Ready; a design that's thrown out must not block the next one.
  const again = !ok && b.status === "approved" && (b.build_attempts ?? 0) + 1 < MAX_BUILD_ATTEMPTS;
  if (again) {
    await run(
      `UPDATE businesses SET status='queued', custom_html=NULL, design_print=NULL, qa_status=NULL, qa_score=NULL, qa_notes=?, build_attempts=build_attempts+1,
         build_error=?, ok_to_send=0, updated_at=datetime('now') WHERE id=?`,
      [notes.slice(0, 2000), `Didn't pass the quality check, being designed again (${notes.slice(0, 200)})`, id],
    );
    await logEvent(id, "qa", `Failed the quality check, so it's being designed again: ${notes.slice(0, 1500)}`);
    return;
  }
  await run("UPDATE businesses SET qa_status=?, qa_notes=?, qa_score=?, design_print=?, qa_at=datetime('now'), updated_at=datetime('now') WHERE id=?", [
    ok ? "passed" : "failed",
    notes.slice(0, 2000),
    score,
    print ? JSON.stringify(print) : null,
    id,
  ]);
  await logEvent(id, "qa", ok ? `Passed the quality check. ${notes.slice(0, 1500)}` : `Held back: failed the quality check (${notes.slice(0, 1500)})`);
  if (ok && b.redesign_note) {
    const what = (changed || "Rebuilt around your note").slice(0, 600);
    await batch([
      { sql: "UPDATE redesigns SET done_at=datetime('now'), changed=? WHERE business_id=? AND done_at IS NULL", args: [what, id] },
      { sql: "UPDATE businesses SET redesign_note=NULL WHERE id=?", args: [id] },
      { sql: "DELETE FROM shots WHERE business_id=? AND kind LIKE 'before_%'", args: [id] },
      eventStmt(id, "redesign", `Redesign done. You asked: ${b.redesign_note}. What changed: ${what}`),
    ]);
  }
  const issue = ok ? await checkEmail(b) : null;
  if (issue) await logEvent(id, "qa", `Can't be sent yet: ${issue.reason}`);
}

/** A demo Anthony sent back was changed by hand: it returns to the batch with what changed, and needs a new yes. */
export async function demoReady(id: number, changed: string) {
  const b = await one<Business>(`SELECT * FROM businesses WHERE id=? AND status='queued' AND NOT ${IS_SITE}`, [id]);
  if (!b) return false;
  await batch([
    { sql: "UPDATE redesigns SET done_at=datetime('now'), changed=? WHERE business_id=? AND done_at IS NULL", args: [changed.slice(0, 600), id] },
    { sql: "UPDATE businesses SET status='approved', redesign_note=NULL, ok_to_send=0, updated_at=datetime('now') WHERE id=?", args: [id] },
    eventStmt(id, "redesign", `Demo changed. ${changed.slice(0, 600)}`),
  ]);
  return true;
}
