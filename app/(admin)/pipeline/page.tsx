import Link from "next/link";
import { all } from "@/lib/db";
import { channelFor } from "@/lib/businesses";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/format";
import { STAGES, type StageKey } from "@/lib/stages";
import { parseJson, STATUS_LABEL, type Business, type Review } from "@/lib/types";
import { PageHead } from "@/components/Nav";
import { Icon, ICONS } from "@/components/icons";
import ApproveAll from "@/components/ApproveAll";
import { approveAllProps, isShown, LEAN, SHOWN, shownCounts } from "@/lib/ready";
import Board, { type BoardLead } from "./Board";

export default async function Pipeline({ searchParams }: { searchParams: Promise<{ stage?: string; q?: string }> }) {
  const sp = await searchParams;
  const s = await getSettings();
  const counts = await shownCounts();
  const n = (k: StageKey) => (STAGES.find((x) => x.key === k)!.statuses as readonly string[]).reduce((a, st) => a + (counts.get(st) ?? 0), 0);
  // Default to the earliest stage that needs attention.
  const fallback = (["recommended", "ready", "building", "reached"] as StageKey[]).find((k) => n(k) > 0) ?? "recommended";
  const stage = STAGES.find((x) => x.key === sp.stage) ?? STAGES.find((x) => x.key === fallback)!;
  const q = (sp.q || "").trim();

  const where = [`status IN (${stage.statuses.map(() => "?").join(",")})`];
  const args: string[] = [...stage.statuses];
  // Only samples that passed the quality check reach Ready; the rest are still Building.
  if (stage.key === "ready") where.push(SHOWN);
  if (stage.key === "building") where[0] = `(${where[0]} OR (status='approved' AND NOT ${SHOWN}))`;
  if (q) {
    where.push("(name LIKE ? OR city LIKE ? OR email LIKE ? OR phone LIKE ?)");
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const early = stage.key === "recommended" || stage.key === "building" || stage.key === "ready";
  const rows = await all<Business>(
    `SELECT ${early ? `${LEAN}, socials, hours, reviews, rating, review_count, street, state, zip, maps_url, site_score, build_attempts` : "*"} FROM businesses WHERE ${where.join(" AND ")} ORDER BY ${
      early
        ? "lead_type = 'outdated' DESC, site_score DESC, rating IS NULL, review_count DESC, id"
        : "needs_response DESC, coalesce(last_reply_at, contacted_at, updated_at) DESC"
    } LIMIT 500`,
    args,
  );

  let board: React.ReactNode = null;
  if (early) {
    const shotIds = new Set(
      (await all<{ business_id: number }>("SELECT business_id FROM shots WHERE kind='desktop'")).map((r) => Number(r.business_id)),
    );
    const redone = new Map(
      stage.key === "ready"
        ? (await all<{ business_id: number; note: string; changed: string | null }>("SELECT business_id, note, changed FROM redesigns WHERE done_at IS NOT NULL ORDER BY id")).map((r) => [Number(r.business_id), { note: r.note, changed: r.changed }])
        : [],
    );
    const leads: BoardLead[] = rows.map((b) => ({
      id: b.id,
      name: b.name,
      status: b.status === "approved" && !isShown(b) ? "queued" : b.status,
      isSample: !!b.is_sample,
      category: b.category,
      town: b.city,
      address: b.address,
      phone: b.phone,
      email: b.email,
      socials: parseJson<string[]>(b.socials, []),
      hours: parseJson<string[]>(b.hours, []),
      rating: b.rating,
      reviewCount: b.review_count,
      reviews: parseJson<Review[]>(b.reviews, []),
      mapsUrl: b.maps_url,
      slug: b.slug,
      channel: channelFor(b, s.outreach_mode),
      leadType: b.lead_type,
      currentSite: b.lead_type === "outdated" ? b.listed_website : null,
      siteIssues: parseJson<string[]>(b.site_issues, []),
      hasShots: shotIds.has(b.id),
      custom: !!b.custom_html && isShown(b),
      buildError: b.status === "queued" ? b.build_error : null,
      buildAttempts: b.build_attempts ?? 0,
      brief: b.design_brief,
      qa: isShown(b) ? b.qa_status : null,
      qaScore: isShown(b) ? b.qa_score : null,
      qaNotes: isShown(b) ? b.qa_notes : null,
      approved: !!b.ok_to_send,
      note: b.redesign_note,
      redone: redone.get(b.id) ?? null,
    }));
    board = (
      <>
        {stage.key === "ready" && <ApproveAll {...(await approveAllProps(s.live_sending === "1"))} />}
        <Board key={stage.key} stage={stage.key as "recommended" | "building" | "ready"} leads={leads} />
      </>
    );
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="stack">
      <PageHead title="Pipeline" sub={stage.hint} />

      <nav className="stepper" aria-label="Stages">
        {STAGES.map((x) => (
          <Link key={x.key} href={`/pipeline?stage=${x.key}`} className={x.key === stage.key ? "on" : ""}>
            {x.label}
            <span className="badge">{n(x.key)}</span>
          </Link>
        ))}
      </nav>

      {board ?? (
        <>
          <div className="toolbar">
            <form className="search">
              <Icon d={ICONS.search} size={15} />
              <input type="hidden" name="stage" value={stage.key} />
              <input name="q" defaultValue={q} placeholder="Search name, town, email, phone" />
            </form>
          </div>
          <div className="card rows">
            <div className="rows-head">
              <span>Business</span>
              <span className="c">Reached out</span>
              <span className="c">Activity</span>
              <span className="c">Next</span>
              <span>Status</span>
            </div>
            {rows.length === 0 && <div className="empty"><b>Nobody here yet</b>{q ? "No matches." : "Businesses show up here as they move along."}</div>}
            {rows.map((b) => (
              <Link key={b.id} href={`/leads/${b.id}`} className={b.needs_response ? "rowi hl" : "rowi"}>
                <span className="nm">
                  <b>{b.name}</b>
                  <span>{[b.category, b.city].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="c">
                  <small>{b.channel === "email" ? "Email" : b.channel === "call" ? "Call" : b.channel === "postcard" ? "Postcard" : "—"}</small>
                  {fmtDate(b.contacted_at)}
                  {b.followups_sent ? " + follow-up" : ""}
                </span>
                <span className="c">
                  <small>Seen / replied</small>
                  {b.views + b.scans > 0 ? `${b.views + b.scans} view${b.views + b.scans > 1 ? "s" : ""}` : "no views"}
                  {b.last_reply_at ? ` · replied ${fmtDate(b.last_reply_at)}` : ""}
                </span>
                <span className={b.follow_up_at && b.follow_up_at <= today ? "c due" : "c"}>
                  <small>Follow up</small>
                  {fmtDate(b.follow_up_at) || "—"}
                </span>
                <span>
                  {b.needs_response ? <span className="pill red">needs reply</span> : <span className={`pill st-${b.status}`}>{STATUS_LABEL[b.status] ?? b.status}</span>}
                </span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
