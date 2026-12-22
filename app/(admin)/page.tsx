import Link from "next/link";
import { all, one } from "@/lib/db";
import { getSettings, setupProblems } from "@/lib/settings";
import { fmtDate } from "@/lib/format";
import ActionButton from "@/components/ActionButton";
import FindLeadsButton from "@/components/FindLeadsButton";
import ApproveAll from "@/components/ApproveAll";
import { approveAllProps } from "@/lib/ready";
import { PageHead } from "@/components/Nav";
import { EventIcon, Icon, ICONS } from "@/components/icons";
import { STAGES } from "@/lib/stages";
import type { Business, EventRow } from "@/lib/types";
import { checkInboxNow, clearFollowUp, markHandled } from "./actions";

type Ev = EventRow & { name: string | null };

function greeting() {
  const h = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function Today() {
  const s = await getSettings();
  const probs = setupProblems(s);
  const today = new Date().toISOString().slice(0, 10);

  const counts = new Map(
    (await all<{ status: string; n: number }>("SELECT status, count(*) AS n FROM businesses GROUP BY status")).map((r) => [
      r.status,
      Number(r.n),
    ]),
  );
  const inStage = (k: string) =>
    (STAGES.find((x) => x.key === k)?.statuses ?? []).reduce((n, st) => n + (counts.get(st) ?? 0), 0);
  const callsToday = Number(
    (await one<{ n: number }>(
      "SELECT count(*) AS n FROM businesses WHERE status='to_call' AND (follow_up_at IS NULL OR follow_up_at <= ?)",
      [today],
    ))?.n ?? 0,
  );
  const needs = await all<Business>("SELECT * FROM businesses WHERE needs_response=1 ORDER BY last_reply_at DESC");
  const due = await all<Business>(
    `SELECT * FROM businesses WHERE follow_up_at IS NOT NULL AND follow_up_at <= ? AND status IN ('contacted','replied','talking')
       AND NOT (channel='email' AND followups_sent=0 AND ?='1' AND status='contacted') ORDER BY follow_up_at`,
    [today, s.followup_enabled],
  );
  const hot = await all<Business>(
    "SELECT * FROM businesses WHERE status='contacted' AND (scans>0 OR views>0) ORDER BY updated_at DESC LIMIT 6",
  );
  const events = await all<Ev>(
    "SELECT e.*, b.name FROM events e LEFT JOIN businesses b ON b.id=e.business_id WHERE e.type NOT IN ('found','edit') ORDER BY e.id DESC LIMIT 14",
  );
  const setup = [...probs.leads, ...probs.email];

  const ready = await approveAllProps(s.live_sending === "1");

  const todos = [
    { n: inStage("recommended"), title: "Recommendations to review", sub: "Approve the ones worth pitching", href: "/pipeline?stage=recommended", ic: "violet", icon: ICONS.spark },
    { n: ready.go.length, title: "Samples ready to send", sub: "Look them over, then approve all", href: "/pipeline?stage=ready", ic: "green", icon: ICONS.send },
    { n: callsToday, title: "Calls for today", sub: "Script and text link included", href: "/calls", ic: "blue", icon: ICONS.calls },
    { n: due.length, title: "Follow-ups due", sub: "People to nudge again", href: "#followups", ic: "", icon: ICONS.refresh },
  ];
  const active = todos.filter((t) => t.n > 0);
  const quiet = todos.filter((t) => t.n === 0);
  const building = inStage("building");

  return (
    <div className="stack lg">
      <div className="hello">
        <PageHead
          title={`${greeting()}, ${s.my_name || "there"}`}
          sub={
            active.length || needs.length
              ? `${active.reduce((n, t) => n + t.n, needs.length)} things need you today.${building ? ` ${building} homepage${building > 1 ? "s are" : " is"} being built.` : ""}`
              : `You're all caught up.${building ? ` ${building} homepage${building > 1 ? "s are" : " is"} being built.` : " New recommendations arrive Monday morning."}`
          }
        >
          <ActionButton action={checkInboxNow} label="Check Gmail" busyLabel="Checking…" />
          <FindLeadsButton />
        </PageHead>
      </div>

      {setup.length > 0 && (
        <details className="setupbar">
          <summary>
            <span className="dot" />
            <b>Finish setup</b>
            <span className="muted">{setup.length} item{setup.length > 1 ? "s" : ""} left before you can go live</span>
            <Link href="/settings" className="btn small">Open settings</Link>
          </summary>
          <ul>{setup.map((p) => <li key={p}>{p}</li>)}</ul>
        </details>
      )}

      <div className="split">
        <div className="stack">
          {needs.length > 0 && (
            <div className="card" id="replies">
              <h3>They wrote back <span className="badge hot">{needs.length}</span></h3>
              {needs.map((b) => (
                <div key={b.id} className="reply">
                  <div className="row gap">
                    <Link href={`/leads/${b.id}`}><b>{b.name}</b></Link>
                    <span className="muted small">{fmtDate(b.last_reply_at, true)}</span>
                  </div>
                  <p className="snippet">{b.last_reply_snippet}</p>
                  <div className="row gap">
                    <a className="btn small primary" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/u/0/#search/${encodeURIComponent("from:" + (b.email || ""))}`}>Reply in Gmail</a>
                    <ActionButton className="btn small ghost" action={markHandled.bind(null, b.id)} label="Mark answered" />
                  </div>
                </div>
              ))}
            </div>
          )}

          <ApproveAll {...ready} />

          {active.map((t) => (
            <Link key={t.title} href={t.href} className="todo">
              <span className={`ic ${t.ic}`}><Icon d={t.icon} size={20} /></span>
              <span className="tx"><b>{t.title}</b><span>{t.sub}</span></span>
              <span className="n" data-count={t.n}>{t.n}</span>
              <span className="go"><Icon d={ICONS.arrow} /></span>
            </Link>
          ))}
          {quiet.length > 0 && (
            <div className="row gap wrap">
              {quiet.map((t) => (
                <span key={t.title} className="pill"><Icon d={ICONS.check} size={12} /> {t.title}: none</span>
              ))}
            </div>
          )}

          {due.length > 0 && (
            <div className="card" id="followups">
              <h3>Follow-ups due</h3>
              {due.map((b) => (
                <div key={b.id} className="item">
                  <div>
                    <Link href={`/leads/${b.id}`}><b>{b.name}</b></Link>
                    <div className="muted small">
                      due {fmtDate(b.follow_up_at)} · {b.channel}
                      {b.phone && <> · <a href={`tel:${b.phone}`}>{b.phone}</a></>}
                    </div>
                  </div>
                  <ActionButton className="btn small ghost" action={clearFollowUp.bind(null, b.id)} label="Done" />
                </div>
              ))}
            </div>
          )}

          {hot.length > 0 && (
            <div className="card">
              <h3>Opened your site, no reply yet</h3>
              {hot.map((b) => (
                <div key={b.id} className="item">
                  <Link href={`/leads/${b.id}`}><b>{b.name}</b></Link>
                  <span className="row gap small">
                    <span className="pill green"><Icon d={ICONS.eye} size={12} /> {b.views + b.scans}×</span>
                    {b.phone && <a href={`tel:${b.phone}`}>{b.phone}</a>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="stack">
          <div className="card">
            <h3>Pipeline</h3>
            <div className="stack" style={{ gap: 2 }}>
              {STAGES.filter((x) => x.key !== "closed").map((x) => (
                <Link key={x.key} href={`/pipeline?stage=${x.key}`} className="item" style={{ textDecoration: "none", padding: "9px 0", alignItems: "center" }}>
                  <span>{x.label}</span>
                  <b style={{ fontVariantNumeric: "tabular-nums" }} data-count={inStage(x.key)}>{inStage(x.key)}</b>
                </Link>
              ))}
            </div>
          </div>
          <div className="card">
            <h3>Recent activity</h3>
            {events.length === 0 && <p className="muted small" style={{ margin: 0 }}>Nothing yet.</p>}
            <ul className="feed">
              {events.map((e) => (
                <li key={e.id}>
                  <EventIcon type={e.type} />
                  <span>
                    {e.business_id && e.name ? <Link href={`/leads/${e.business_id}`}>{e.name}</Link> : null} {e.detail}
                    <span className="when">{fmtDate(e.created_at, true)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
