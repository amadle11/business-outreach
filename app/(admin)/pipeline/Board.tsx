"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  approveLeads,
  approvedIds,
  rebuildSites,
  removeLeads,
  sendNow,
  unreviewLeads,
  updateEmail,
  useTemplateSite,
} from "../actions";
import type { Review } from "@/lib/types";
import type { SendSummary } from "@/lib/send";
import { Icon, ICONS } from "@/components/icons";

export type BoardLead = {
  id: number;
  name: string;
  status: string;
  isSample: boolean;
  category: string | null;
  town: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  socials: string[];
  hours: string[];
  rating: number | null;
  reviewCount: number | null;
  reviews: Review[];
  mapsUrl: string | null;
  slug: string;
  channel: "email" | "postcard" | "call" | "none";
  leadType: string;
  currentSite: string | null;
  siteIssues: string[];
  hasShots: boolean;
  custom: boolean;
  buildError: string | null;
  buildAttempts: number;
  buildNotes: string | null;
};

type Stage = "recommended" | "building" | "ready";
const CH_LABEL = { email: "Email", postcard: "Postcard", call: "Call", none: "No way to reach" };

export default function Board({ stage, leads, live }: { stage: Stage; leads: BoardLead[]; live: boolean }) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<SendSummary | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      email: leads.filter((l) => l.channel === "email").length,
      call: leads.filter((l) => l.channel === "call").length,
      postcard: leads.filter((l) => l.channel === "postcard").length,
      none: leads.filter((l) => l.channel === "none").length,
    }),
    [leads],
  );
  const sendCount = counts.email + counts.call + counts.postcard;

  const toggle = (id: number) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const ids = leads.filter((l) => sel.has(l.id)).map((l) => l.id);
  const allSelected = leads.length > 0 && leads.every((l) => sel.has(l.id));
  const bulk = (fn: (ids: number[]) => Promise<void>) =>
    start(async () => {
      await fn(ids);
      setSel(new Set());
    });

  const send = () =>
    start(async () => {
      const list = await approvedIds();
      const total: SendSummary = { emailed: 0, postcards: 0, calls: 0, tests: 0, skipped: [], errors: [] };
      for (let i = 0; i < list.length; i += 3) {
        setProgress(`Sending ${Math.min(i + 3, list.length)} of ${list.length}…`);
        const r = await sendNow(list.slice(i, i + 3));
        total.emailed += r.emailed;
        total.postcards += r.postcards;
        total.calls += r.calls;
        total.tests += r.tests;
        total.skipped.push(...r.skipped);
        total.errors.push(...r.errors);
      }
      setProgress(null);
      setResult(total);
      setConfirming(false);
    });

  return (
    <div className="stack">
      {result && (
        <div className="card ok">
          <b>
            Sent: {result.emailed} emailed, {result.calls} added to your <Link href="/calls">call list</Link>
            {result.postcards ? `, ${result.postcards} postcards` : ""}
            {result.tests ? ` (${result.tests} practice sends went to you)` : ""}.
          </b>
          {result.skipped.map((x) => <div key={x.name} className="small">Skipped {x.name}: {x.reason}</div>)}
          {result.errors.map((x) => <div key={x.name} className="small err">Failed {x.name}: {x.error}</div>)}
          <div className="small">They&apos;re now under <Link href="/pipeline?stage=reached">Reached out</Link>.</div>
        </div>
      )}

      {leads.length > 0 && (
        <div className="toolbar">
          <label className="row gap small" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={allSelected} onChange={() => setSel(allSelected ? new Set() : new Set(leads.map((l) => l.id)))} />
            Select all
          </label>
          <span className="spacer" />
          {stage === "ready" && (
            <span className="hint">
              {counts.email} by email · {counts.call} to call{counts.postcard ? ` · ${counts.postcard} postcard` : ""}
              {counts.none > 0 && ` · ${counts.none} need an email or phone`}
            </span>
          )}
        </div>
      )}

      {leads.length === 0 && (
        <div className="card empty">
          {stage === "recommended" && <><b>No recommendations right now</b>New ones arrive Monday morning, or press &quot;Find leads&quot; on Today.</>}
          {stage === "building" && <><b>Nothing being built</b>Approve a recommendation and its homepage gets built here, usually within the hour.</>}
          {stage === "ready" && <><b>Nothing ready yet</b>Homepages land here once they&apos;re built.</>}
        </div>
      )}

      {leads.map((l, i) => (
        <LeadCard key={l.id} l={l} i={i} selected={sel.has(l.id)} onToggle={() => toggle(l.id)} busy={pending} start={start} />
      ))}

      {(ids.length > 0 || (stage === "ready" && sendCount > 0)) && (
        <div className="actionbar">
          <div style={{ flex: 1, minWidth: 180 }}>
            {ids.length > 0 ? (
              <b>{ids.length} selected</b>
            ) : (
              <>
                <b>{sendCount} ready to go</b>
                <div className="small muted">{live ? "Live: emails go to the businesses." : "Practice mode: every email comes to you instead."}</div>
              </>
            )}
          </div>
          {ids.length > 0 && stage === "recommended" && (
            <>
              <button className="btn" disabled={pending} onClick={() => bulk(removeLeads)}>Remove</button>
              <button className="btn accent" disabled={pending} onClick={() => bulk(approveLeads)}>
                <Icon d={ICONS.hammer} size={15} /> Approve and build {ids.length}
              </button>
            </>
          )}
          {ids.length > 0 && stage === "building" && (
            <>
              <button className="btn" disabled={pending} onClick={() => bulk(unreviewLeads)}>Cancel build</button>
              <button className="btn" disabled={pending} onClick={() => bulk(useTemplateSite)}>Use basic site</button>
            </>
          )}
          {ids.length > 0 && stage === "ready" && (
            <>
              <button className="btn" disabled={pending} onClick={() => bulk(unreviewLeads)}>Move back</button>
              <button className="btn" disabled={pending} onClick={() => bulk(rebuildSites)}>Rebuild</button>
            </>
          )}
          {ids.length === 0 && stage === "ready" && (
            !confirming ? (
              <button className="btn accent big" disabled={pending} onClick={() => setConfirming(true)}>
                <Icon d={ICONS.send} size={16} /> Send all {sendCount}
              </button>
            ) : (
              <>
                <button className="btn" onClick={() => setConfirming(false)} disabled={pending}>Cancel</button>
                <button className="btn accent big" disabled={pending} onClick={send}>
                  {pending ? progress || "Sending…" : live ? `Yes, send ${sendCount} for real` : `Yes, send ${sendCount} (practice)`}
                </button>
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}

function LeadCard({
  l,
  i,
  selected,
  onToggle,
  busy,
  start,
}: {
  l: BoardLead;
  i: number;
  selected: boolean;
  onToggle: () => void;
  busy: boolean;
  start: (fn: () => Promise<void>) => void;
}) {
  const [email, setEmail] = useState(l.email || "");
  const dirty = email !== (l.email || "");
  const where = l.address?.split(",")[1]?.trim() ?? l.town ?? "";
  const searchEmail = `https://www.google.com/search?q=${encodeURIComponent(`"${l.name}" ${where} email`)}`;
  return (
    <div className={`card lead ${selected ? "sel" : ""}`} style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
      <div className="lead-head">
        <input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${l.name}`} />
        <h3><Link href={`/leads/${l.id}`}>{l.name}</Link></h3>
        <span className="meta">
          {[l.category, where, l.rating ? `★ ${l.rating.toFixed(1)} (${l.reviewCount})` : null].filter(Boolean).join(" · ")}
        </span>
        {l.isSample && <span className="pill">sample</span>}
        <span className="spacer" />
        {l.leadType === "outdated" ? <span className="pill red">Outdated site</span> : <span className="pill orange">No website</span>}
        <span className={`pill ch-${l.channel}`}>{CH_LABEL[l.channel]}</span>
      </div>

      <div className="lead-main">
        <div className="ba">
          <div>
            <div className="ba-label">
              Today
              {l.currentSite && <a href={l.currentSite} target="_blank" rel="noreferrer">visit ↗</a>}
            </div>
            {!l.currentSite ? (
              <div className="frame none"><div><b>No website</b>Only a Google listing{l.socials.length ? " and social pages" : ""}.</div></div>
            ) : l.hasShots ? (
              <div className="shots-pair">
                <a className="frame" href={`/api/shot?id=${l.id}&kind=desktop`} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/shot?id=${l.id}&kind=desktop`} alt={`${l.name} site on a computer`} loading="lazy" />
                </a>
                <a className="frame phone" href={`/api/shot?id=${l.id}&kind=mobile`} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/shot?id=${l.id}&kind=mobile`} alt={`${l.name} site on a phone`} loading="lazy" />
                </a>
              </div>
            ) : (
              <div className="frame none"><div><b>Screenshot coming</b>Taken within the hour.</div></div>
            )}
            {l.siteIssues.length > 0 && <ul className="issues">{l.siteIssues.map((x) => <li key={x}>{x}</li>)}</ul>}
          </div>
          <div>
            <div className="ba-label after">
              {l.status === "new" ? "Ours (rough draft)" : "Ours"}
              {l.status !== "queued" && <a href={`/p/${l.slug}`} target="_blank" rel="noreferrer">open ↗</a>}
            </div>
            {l.status === "queued" ? (
              <div className="frame building">
                <div><b>Building…</b>{l.buildError ? `Retrying (${l.buildAttempts} tries)` : "Researching and designing"}</div>
              </div>
            ) : (
              <a className="frame" href={`/p/${l.slug}`} target="_blank" rel="noreferrer">
                <iframe src={`/p/${l.slug}`} loading="lazy" tabIndex={-1} title={`${l.name} preview`} />
                {l.status === "new" && <span className="tag">Real one is built after you approve</span>}
                {l.status === "approved" && !l.custom && <span className="tag">Basic template</span>}
              </a>
            )}
          </div>
        </div>

        <div className="facts">
          <div><b>Phone</b><span>{l.phone ? <a href={`tel:${l.phone}`}>{l.phone}</a> : <span className="muted">none listed</span>}</span></div>
          <div>
            <b>Email</b>
            <span className="row gap">
              <input className="inline" value={email} placeholder="not found, paste one" onChange={(e) => setEmail(e.target.value)} />
              {dirty ? (
                <button className="btn small primary" onClick={() => start(() => updateEmail(l.id, email))}>Save</button>
              ) : (
                <a className="small muted" href={searchEmail} target="_blank" rel="noreferrer">find</a>
              )}
            </span>
          </div>
          <div><b>Address</b><span>{l.address || <span className="muted">none listed</span>}</span></div>
          {l.socials.length > 0 && (
            <div><b>Social</b><span>{l.socials.map((s) => <a key={s} href={s} target="_blank" rel="noreferrer" className="trunc">{s.replace(/^https?:\/\/(www\.)?/, "")}</a>)}</span></div>
          )}
          {l.mapsUrl && <div><b>Google</b><span><a href={l.mapsUrl} target="_blank" rel="noreferrer">Maps listing ↗</a></span></div>}
          {l.reviews.length > 0 && (
            <div>
              <b>Reviews</b>
              <details>
                <summary>{l.reviews.length} recent</summary>
                {l.reviews.map((r, k) => (
                  <p key={k} className="review-q"><b>{"★".repeat(Math.round(r.rating))}</b> {r.text} <span className="muted">· {r.author}</span></p>
                ))}
              </details>
            </div>
          )}
          {l.buildNotes && l.status === "approved" && (
            <div>
              <b>Built from</b>
              <details><summary>Sources and checks</summary><p className="small" style={{ whiteSpace: "pre-wrap" }}>{l.buildNotes}</p></details>
            </div>
          )}
          {l.status === "queued" && l.buildError && <div><b>Last try</b><span className="small err">{l.buildError}</span></div>}
        </div>
      </div>

      <div className="lead-foot">
        {l.status === "new" && (
          <>
            <button className="btn small primary" disabled={busy} onClick={() => start(() => approveLeads([l.id]))}>
              <Icon d={ICONS.hammer} size={14} /> Approve and build
            </button>
            <button className="btn small ghost danger" disabled={busy} onClick={() => start(() => removeLeads([l.id]))}>Not a fit</button>
          </>
        )}
        {l.status === "queued" && (
          <>
            <span className="pill violet"><span className="dot live" /> Building</span>
            <span className="spacer" />
            <button className="btn small ghost" disabled={busy} onClick={() => start(() => useTemplateSite([l.id]))}>Use basic site</button>
            <button className="btn small ghost" disabled={busy} onClick={() => start(() => unreviewLeads([l.id]))}>Cancel</button>
          </>
        )}
        {l.status === "approved" && (
          <>
            <a className="btn small primary" href={`/p/${l.slug}`} target="_blank" rel="noreferrer"><Icon d={ICONS.eye} size={14} /> Check the homepage</a>
            <Link className="btn small" href={`/leads/${l.id}`}>Preview message</Link>
            <span className="spacer" />
            {!l.isSample && <button className="btn small ghost" disabled={busy} onClick={() => start(() => rebuildSites([l.id]))}><Icon d={ICONS.refresh} size={14} /> Rebuild</button>}
            <button className="btn small ghost" disabled={busy} onClick={() => start(() => unreviewLeads([l.id]))}>Move back</button>
          </>
        )}
      </div>
    </div>
  );
}
