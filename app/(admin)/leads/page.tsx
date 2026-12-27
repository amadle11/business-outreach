import Link from "next/link";
import { all } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { LEAN } from "@/lib/ready";
import { isTrack, parseTracks, TRACKS } from "@/lib/tracks";
import { STATUS_LABEL, type Business } from "@/lib/types";
import { PageHead } from "@/components/Nav";
import { Icon, ICONS } from "@/components/icons";

const SHOW = [
  { key: "open", label: "Can be emailed", sql: "status='new' AND email IS NOT NULL", empty: "Every lead with an address is already in the batch or sent. The weekday search adds more." },
  { key: "batch", label: "In the batch", sql: "status IN ('queued','approved')", empty: "Nothing is being built or waiting for an answer." },
  { key: "sent", label: "Sent", sql: "status IN ('contacted','replied','talking')", empty: "Nothing has gone out yet." },
  { key: "won", label: "Clients", sql: "status='won'", empty: "The first client shows up here." },
  { key: "parked", label: "Parked", sql: "status='new' AND email IS NULL", empty: "Nobody is parked." },
  { key: "closed", label: "Closed", sql: "status IN ('removed','lost','opted_out')", empty: "Nobody was skipped or said no." },
] as const;

/** Every lead, to look things up. Nothing here needs a decision. */
export default async function Leads({ searchParams }: { searchParams: Promise<{ show?: string; track?: string; q?: string }> }) {
  const sp = await searchParams;
  const track = isTrack(sp.track) ? sp.track : null;
  const q = (sp.q || "").trim();
  const t = track ? `(',' || tracks || ',') LIKE '%,${track},%'` : "1";
  const n = (await all<Record<string, number>>(`SELECT ${SHOW.map((x) => `sum(${x.sql}) AS ${x.key}`).join(", ")} FROM businesses WHERE ${t}`))[0];
  const show = SHOW.find((x) => x.key === sp.show) ?? SHOW.find((x) => Number(n[x.key]) > 0) ?? SHOW[0];
  const like = `%${q}%`;
  const rows = await all<Business>(
    `SELECT ${LEAN} FROM businesses WHERE ${t} AND ${q ? "status NOT IN ('modern_site','checking') AND (name LIKE ? OR city LIKE ? OR category LIKE ? OR email LIKE ?)" : show.sql} ORDER BY coalesce(contacted_at, updated_at) DESC LIMIT 300`,
    q ? [like, like, like, like] : [],
  );
  const url = (o: { show?: string; track?: string | null }) => `/leads?${new URLSearchParams(Object.entries({ show: o.show ?? show.key, track: o.track === undefined ? track ?? "" : o.track ?? "" }).filter(([, v]) => v))}`;
  return (
    <div className="stack">
      <PageHead title="Leads" sub="Everyone found so far. Only businesses with an email address get anything built." />
      <div className="toolbar">
        <div className="chips" role="group" aria-label="Track">
          {[{ key: null, name: "All tracks" }, ...TRACKS].map((x) => <Link key={x.name} href={url({ track: x.key })} className={`chip ${track === x.key ? "on" : ""}`}>{x.name}</Link>)}
        </div>
        <form className="search"><Icon d={ICONS.search} size={15} />{track && <input type="hidden" name="track" value={track} />}<input name="q" defaultValue={q} placeholder="Name, town, type or email" aria-label="Search leads" /></form>
      </div>
      {!q && (
        <nav className="stepper" aria-label="Which leads">
          {SHOW.map((x) => <Link key={x.key} href={url({ show: x.key })} className={x.key === show.key ? "on" : ""}>{x.label}<span className="badge">{Number(n[x.key] ?? 0)}</span></Link>)}
        </nav>
      )}
      <div className="card rows">
        {rows.length === 0 && <div className="empty">{q ? `Nothing matches "${q}".` : show.empty}</div>}
        {rows.map((b) => (
          <Link key={b.id} href={`/leads/${b.id}`} className={b.needs_response ? "rowi lead3 hl" : "rowi lead3"}>
            <span className="nm"><b>{b.name}</b><span>{[b.category, b.city].filter(Boolean).join(" in ")}</span></span>
            <span className="c">{b.contacted_at ? `Emailed ${fmtDate(b.contacted_at)}` : b.email || b.email_note || "No address found"}</span>
            <span className="row gap wrap">
              {parseTracks(b.tracks).map((k) => <span key={k} className="pill">{TRACKS.find((x) => x.key === k)!.name}</span>)}
              {(q || show.key === "closed" || show.key === "sent") && <span className={`pill st-${b.status}`}>{STATUS_LABEL[b.status] ?? b.status}</span>}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
