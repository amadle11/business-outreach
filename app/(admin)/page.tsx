import Link from "next/link";
import { all, one } from "@/lib/db";
import { getSettings, setupProblems } from "@/lib/settings";
import { fmtDate } from "@/lib/format";
import { FIRST_SEND } from "@/lib/clock";
import { approvedState, followUpState, trackCounts } from "@/lib/flow";
import { LEAN, readySplit, SHOWN } from "@/lib/ready";
import { leadTrack, TRACKS } from "@/lib/tracks";
import { previewUrl } from "@/lib/template";
import type { Business } from "@/lib/types";
import ActionButton from "@/components/ActionButton";
import SampleReview from "@/components/SampleReview";
import { PageHead } from "@/components/Nav";
import { checkInboxNow, markHandled } from "./actions";

const s1 = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The whole flow on one page (Anthony, Dec 27 2026): this week's batch, what's sent and its follow up, what came back,
// and simple numbers per track. Nobody approves raw leads: Anthony only ever sees finished work.
export default async function ThisWeek() {
  const s = await getSettings();
  const { go, out } = await readySplit();
  const waiting = go.filter((b) => !b.ok_to_send), approved = go.filter((b) => b.ok_to_send);
  const counts = await trackCounts();
  const replies = await all<Business>("SELECT * FROM businesses WHERE needs_response=1 ORDER BY last_reply_at DESC");
  const sent = await all<Business>(`SELECT ${LEAN} FROM businesses WHERE status IN ('contacted','replied','talking') AND needs_response=0 ORDER BY contacted_at DESC LIMIT 40`);
  const building = Number((await one<{ n: number }>(`SELECT count(*) AS n FROM businesses WHERE is_sample=0 AND email IS NOT NULL AND (status='queued' OR (status='approved' AND NOT ${SHOWN} AND coalesce(qa_status,'')<>'failed'))`))?.n ?? 0);
  const redone = new Map((await all<{ business_id: number; note: string; changed: string | null }>("SELECT business_id, note, changed FROM redesigns WHERE done_at IS NOT NULL ORDER BY id")).map((r) => [Number(r.business_id), r]));
  const notes = await all<{ id: number; name: string; redesign_note: string }>("SELECT id, name, redesign_note FROM businesses WHERE status='queued' AND redesign_note IS NOT NULL ORDER BY id");
  const problems = setupProblems(s);
  const chat = waiting
    .map((b, i) => {
      const r = redone.get(b.id);
      return `${i + 1}. ${b.name}${b.city ? `, ${b.city}` : ""} (${leadTrack(b).name})\n${previewUrl(b)}${r ? `\nYou asked: ${r.note}\nWhat changed: ${r.changed}` : ""}`;
    })
    .join("\n\n");

  return (
    <div className="stack lg">
      <PageHead title="This week" sub={waiting.length ? `${s1(waiting.length, "sample needs", "samples need")} an answer.` : replies.length ? "Someone wrote back." : "Nothing needs you right now."}>
        <ActionButton action={checkInboxNow} label="Check for replies" busyLabel="Checking…" />
      </PageHead>

      {replies.length > 0 && (
        <section className="card" id="replies">
          <h3>They wrote back</h3>
          {replies.map((b) => (
            <div key={b.id} className="reply">
              <div className="row gap"><Link href={`/leads/${b.id}`}><b>{b.name}</b></Link><span className="pill">{leadTrack(b).name}</span><span className="muted small">{fmtDate(b.last_reply_at, true)}</span></div>
              <p className="snippet">{b.last_reply_snippet}</p>
              <div className="row gap">
                <a className="btn small primary" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/u/0/#search/${encodeURIComponent("from:" + (b.email || ""))}`}>Reply in Gmail</a>
                <ActionButton className="btn small ghost" action={markHandled.bind(null, b.id)} label="Mark answered" />
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="card" id="batch">
        <h3>This week&apos;s batch</h3>
        {waiting.length === 0 && <p className="muted" style={{ margin: 0 }}>{building ? `${s1(building, "sample is", "samples are")} still being built. They show up here once they're good enough to look at.` : "Every finished sample has an answer. The next batch is about five, Systems and Automations first."}</p>}
        <ul className="wk">
          {waiting.map((b) => (
            <li key={b.id}>
              <div>
                <Link href={`/leads/${b.id}`} className="wk-name">{b.name}</Link>
                <span className="pill">{leadTrack(b).name}</span>
                <span className="muted small">{[b.category, b.city].filter(Boolean).join(" in ")}</span>
                {redone.has(b.id) && <p className="small"><b>You asked:</b> {redone.get(b.id)!.note}<br /><b>What changed:</b> {redone.get(b.id)!.changed}</p>}
              </div>
              <a className="btn" href={previewUrl(b)} target="_blank" rel="noreferrer">See the {leadTrack(b).key === "sites" ? "sample" : "demo"}</a>
              <SampleReview id={b.id} name={b.name} approved={false} canApprove />
            </li>
          ))}
        </ul>
        {waiting.length > 0 && building > 0 && <p className="muted small">{s1(building, "more is", "more are")} still being built.</p>}
        {notes.map((n) => <p key={n.id} className="small" style={{ margin: "10px 0 0" }}><Link href={`/leads/${n.id}`}><b>{n.name}</b></Link> is being redone from your note: {n.redesign_note}</p>)}
        {out.length > 0 && <p className="muted small" style={{ margin: "14px 0 0" }}>{s1(out.length, "finished sample is", "finished samples are")} parked because there is no address to email: {out.map(({ b }, i) => <span key={b.id}>{i > 0 && ", "}<Link href={`/leads/${b.id}`}>{b.name}</Link></span>)}.</p>}
        {waiting.length > 0 && (
          <details className="collapse" style={{ marginTop: 18 }}>
            <summary>Copy the list for the chat</summary>
            <pre data-batch className="emailpre" style={{ userSelect: "all", overflowWrap: "anywhere" }}>{`${chat}\n\nReply approve, redesign (and what to change) or skip for each one.`}</pre>
          </details>
        )}
      </section>

      <section className="card" id="sent">
        <h3>Sent</h3>
        {approved.length + sent.length === 0 && <p className="muted" style={{ margin: 0 }}>Nothing has gone out yet.</p>}
        <ul className="wk sent">
          {approved.map((b) => (
            <li key={b.id}>
              <div><Link href={`/leads/${b.id}`} className="wk-name">{b.name}</Link><span className="pill">{leadTrack(b).name}</span></div>
              <span className="small">{approvedState(s)}</span>
            </li>
          ))}
          {sent.map((b) => (
            <li key={b.id}>
              <div><Link href={`/leads/${b.id}`} className="wk-name">{b.name}</Link><span className="pill">{leadTrack(b).name}</span><span className="muted small">Emailed {fmtDate(b.contacted_at)}{b.views ? `, opened ${s1(b.views, "time")}` : ""}</span></div>
              <span className="small">{followUpState(b, s, FIRST_SEND)}</span>
            </li>
          ))}
        </ul>
        {problems.length > 0 && <p className="muted small" style={{ margin: "14px 0 0" }}>Before Live can be turned on: {problems.join("; ")}.</p>}
      </section>

      <section className="card rows" id="tracks">
        <table className="table tracks">
          <thead><tr><th>Track</th><th>Leads</th><th>Ready</th><th>Sent</th><th>Replies</th></tr></thead>
          <tbody>
            {TRACKS.map((t) => (
              <tr key={t.key}>
                <td><Link href={`/leads?track=${t.key}`}><b>{t.name}</b></Link><span className="muted small">{t.line} {t.demo && <a href={t.demo} target="_blank" rel="noreferrer">See the demo</a>}</span></td>
                <td><b>{counts[t.key].leads}</b>{counts[t.key].parked > 0 && <span className="muted small">{counts[t.key].parked} parked</span>}</td>
                <td><b>{counts[t.key].ready}</b></td><td><b>{counts[t.key].sent}</b></td><td><b>{counts[t.key].replies}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="muted small" style={{ margin: 0 }}>Parked means no email address, so nothing gets built or sent. <a href="/offer/" target="_blank" rel="noreferrer">Offer sheet and FAQ</a></p>
    </div>
  );
}
