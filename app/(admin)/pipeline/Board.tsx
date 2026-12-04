"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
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
  useShortcuts();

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
          {stage === "recommended" && (
            <span className="hint keys"><kbd>J</kbd><kbd>K</kbd> move · <kbd>A</kbd> approve · <kbd>X</kbd> not a fit · <kbd>O</kbd> open</span>
          )}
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
    <article
      className={`card lead ${selected ? "sel" : ""}`}
      tabIndex={0}
      data-lead={l.id}
      data-status={l.status}
      data-href={`/p/${l.slug}`}
      aria-label={l.name}
    >
      <div className="lead-thumbs">
        <figure>
          <figcaption>Today</figcaption>
          {!l.currentSite ? (
            <div className="frame none sm"><Icon d={ICONS.globe} size={18} /><span>No website</span></div>
          ) : l.hasShots ? (
            <a className="frame sm" href={`/api/shot?id=${l.id}&kind=desktop`} target="_blank" rel="noreferrer" title="Their site today">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/shot?id=${l.id}&kind=desktop`} alt={`${l.name} site today`} loading="lazy" />
            </a>
          ) : (
            <a className="frame none sm" href={l.currentSite} target="_blank" rel="noreferrer"><Icon d={ICONS.image} size={18} /><span>Screenshot soon</span></a>
          )}
        </figure>
        <figure>
          <figcaption className="after">{l.status === "new" ? "Draft" : "Ours"}</figcaption>
          {l.status === "queued" ? (
            <div className="frame building sm"><span className="pill violet"><span className="dot live" /> Building</span></div>
          ) : (
            <a className="frame sm" href={`/p/${l.slug}`} target="_blank" rel="noreferrer" title="Open our homepage">
              <iframe src={`/p/${l.slug}`} loading="lazy" tabIndex={-1} title={`${l.name} preview`} />
            </a>
          )}
        </figure>
      </div>

      <div className="lead-info">
        <div className="lead-title">
          <input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${l.name}`} />
          <h3><Link href={`/leads/${l.id}`}>{l.name}</Link></h3>
          {l.isSample && <span className="pill">sample</span>}
        </div>
        <div className="meta">
          {[l.category, where, l.rating ? `★ ${l.rating.toFixed(1)} (${l.reviewCount})` : null].filter(Boolean).join(" · ")}
        </div>
        <ul className="issues">
          {l.leadType === "outdated" ? null : <li className="soft">No website</li>}
          {l.siteIssues.slice(0, 3).map((x) => <li key={x}>{x}</li>)}
          {l.siteIssues.length > 3 && <li className="soft">+{l.siteIssues.length - 3} more</li>}
        </ul>
        <div className="contact">
          {l.phone ? <a href={`tel:${l.phone}`} className="cpill"><Icon d={ICONS.calls} size={13} />{l.phone}</a> : <span className="cpill muted">No phone</span>}
          <span className="emailfield">
            <Icon d={ICONS.mail} size={13} />
            <input value={email} placeholder="Add email" onChange={(e) => setEmail(e.target.value)} aria-label={`Email for ${l.name}`} />
            {dirty ? (
              <button className="btn small primary" onClick={() => start(() => updateEmail(l.id, email))}>Save</button>
            ) : !l.email ? (
              <a className="small" href={searchEmail} target="_blank" rel="noreferrer">find</a>
            ) : null}
          </span>
          {l.mapsUrl && <a href={l.mapsUrl} target="_blank" rel="noreferrer" className="cpill"><Icon d={ICONS.map} size={13} />Maps</a>}
          <span className={`cpill ch-${l.channel}`}>{CH_LABEL[l.channel]}</span>
        </div>
        {l.status === "queued" && l.buildError && <div className="small err">Last try: {l.buildError}</div>}
      </div>

      <div className="lead-actions">
        {l.status === "new" && (
          <>
            <button className="btn primary" disabled={busy} onClick={() => start(() => approveLeads([l.id]))} data-act="approve">
              <Icon d={ICONS.hammer} size={14} /> Approve and build
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => start(() => removeLeads([l.id]))} data-act="skip">Not a fit</button>
          </>
        )}
        {l.status === "queued" && (
          <>
            <button className="btn" disabled={busy} onClick={() => start(() => useTemplateSite([l.id]))}>Use basic site</button>
            <button className="btn ghost" disabled={busy} onClick={() => start(() => unreviewLeads([l.id]))}>Cancel</button>
          </>
        )}
        {l.status === "approved" && (
          <>
            <a className="btn primary" href={`/p/${l.slug}`} target="_blank" rel="noreferrer"><Icon d={ICONS.eye} size={14} /> Check homepage</a>
            <Link className="btn" href={`/leads/${l.id}`}>Preview message</Link>
            {!l.isSample && <button className="btn ghost" disabled={busy} onClick={() => start(() => rebuildSites([l.id]))}><Icon d={ICONS.refresh} size={14} /> Rebuild</button>}
          </>
        )}
      </div>
    </article>
  );
}

/** J/K move between cards, A approves, X skips, O opens our homepage, Space selects. */
function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-lead]"));
      if (!cards.length) return;
      const cur = t.closest<HTMLElement>("[data-lead]");
      const idx = cur ? cards.indexOf(cur) : -1;
      const k = e.key.toLowerCase();
      if (k === "j" || k === "k") {
        e.preventDefault();
        const next = cards[Math.max(0, Math.min(cards.length - 1, idx + (k === "j" ? 1 : -1)))] ?? cards[0];
        next.focus();
        next.scrollIntoView({ block: "center", behavior: "smooth" });
      } else if (cur && (k === "a" || k === "x")) {
        cur.querySelector<HTMLButtonElement>(`[data-act="${k === "a" ? "approve" : "skip"}"]`)?.click();
      } else if (cur && k === "o") {
        window.open(cur.dataset.href, "_blank");
      } else if (cur && k === " ") {
        e.preventDefault();
        cur.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
