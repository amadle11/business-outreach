import Link from "next/link";
import { all } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/format";
import { FIRST_SEND } from "@/lib/clock";
import { approvedState, followUpState } from "@/lib/flow";
import { homeNumbers, type Latest } from "@/lib/home";
import { LEAN } from "@/lib/ready";
import { leadTrack } from "@/lib/tracks";
import { previewUrl } from "@/lib/template";
import type { Business } from "@/lib/types";
import ActionButton from "@/components/ActionButton";
import { PageHead } from "@/components/Nav";
import { checkInboxNow, markHandled } from "./actions";

const s1 = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Tile({ label, n, unit, children, latest, none }: { label: string; n: number; unit?: string; children: React.ReactNode; latest: Latest | null; none: string }) {
  return (
    <li>
      <h2>{label}</h2>
      <p className="pipe-n"><b>{n}</b>{unit && <span>{unit}</span>}</p>
      <div className="pipe-more">{children}</div>
      <p className="pipe-last"><span>Latest</span>{latest ? <>{latest.id ? <Link href={`/leads/${latest.id}`}>{latest.text}</Link> : latest.text}{latest.at && <time>{fmtDate(latest.at, true)}</time>}</> : none}</p>
    </li>
  );
}

// The pipeline at a glance (Anthony, Dec 28 2026): six numbers, what changed last for each, the two tracks, and the
// reason for anything stuck. Nothing here starts a build, approves a sample or sends. Approve, Redesign and Skip are on each lead's page.
export default async function Home() {
  const s = await getSettings();
  const { leads, tracks, built, passed, sent, replies, blocked, waiting } = await homeNumbers(s);
  const wrote = replies.n ? await all<Business>("SELECT * FROM businesses WHERE needs_response=1 ORDER BY last_reply_at DESC") : [];
  const out = await all<Business>(`SELECT ${LEAN} FROM businesses WHERE status IN ('contacted','replied','talking') AND needs_response=0 ORDER BY contacted_at DESC LIMIT 40`);

  return (
    <div className="stack lg">
      <PageHead title="Business Outreach" sub={`${replies.n ? `${s1(replies.n, "reply needs", "replies need")} an answer.` : "No replies are waiting."} ${blocked.list.length ? `${s1(blocked.list.length, "thing is", "things are")} blocked, with the reason below.` : "Nothing is blocked."}`}>
        <ActionButton action={checkInboxNow} label="Check for replies" busyLabel="Checking…" />
      </PageHead>

      <ol className="card pipe" id="pipeline" aria-label="Business Outreach pipeline">
        <Tile label="Leads found" n={leads.found} latest={leads.latest} none="No leads yet">
          <p><b>{leads.verified}</b> with a verified email</p>
          {leads.unsure > 0 && <p>{leads.unsure} more with an address that didn&apos;t pass the check</p>}
        </Tile>
        <Tile label="Sites built" n={built.n} latest={built.latest} none="No site built yet">
          <p>{built.building} being built now</p>
          {built.checking > 0 && <p>{built.checking} in the quality check</p>}
        </Tile>
        <Tile label="Passed the quality check, waiting to send" n={passed.n} latest={passed.latest} none="None has passed yet">
          <p>{passed.needYes ? `${passed.needYes} not approved in the app yet` : passed.n ? "All approved" : "Nothing is waiting"}</p>
          {passed.demos > 0 && <p>{s1(passed.demos, "other lead is", "other leads are")} set to get a demo, not a site</p>}
        </Tile>
        <Tile label="Emails sent" n={sent.today} unit="today" latest={sent.latest} none="Nothing has gone out yet">
          <p><b>{sent.total}</b> in total</p>
          <p>{sent.used === null ? "Today's count can't be read, so nothing is sent" : `${sent.used} of today's limit of ${sent.limit} used`}</p>
          {sent.next && <p>{sent.next}</p>}
        </Tile>
        <Tile label="Replies waiting" n={replies.n} latest={replies.latest} none="No business has written back yet">
          <p>{replies.checked ? `Gmail last checked ${fmtDate(replies.checked, true)}` : "Gmail hasn't been checked yet"}</p>
        </Tile>
        <Tile label="Blocked" n={blocked.list.length} latest={blocked.latest} none={blocked.list.length ? "The app doesn't save when this changed" : "Nothing is stuck"}>
          <p>{blocked.list.length ? "Each one and its reason is right below" : "Everything can move"}</p>
        </Tile>
      </ol>

      <section className="card" id="tracks">
        <h3>The two tracks</h3>
        <dl className="two">
          <div><dt>Bad site, or none</dt><dd><b>{tracks.bad}</b>Meant for the website offer first</dd></div>
          <div><dt>Good site</dt><dd><b>{tracks.good}</b>Meant for the process offer</dd></div>
          <div><dt>Not judged yet</dt><dd><b>{tracks.unknown}</b>The app couldn&apos;t tell from its website check</dd></div>
        </dl>
        <p className="muted small" style={{ margin: "14px 0 0" }}>Counts every lead with an email address.</p>
      </section>

      {blocked.list.length > 0 && (
        <section className="card" id="blocked">
          <h3>What&apos;s blocked, and why</h3>
          <ul className="wk sent">
            {blocked.list.map((x) => (
              <li key={x.id ?? x.name}>
                <div>{x.id ? <Link href={`/leads/${x.id}`} className="wk-name">{x.name}</Link> : <span className="wk-name">{x.name}</span>}<p>{x.reason}</p></div>
                {x.at && <span className="muted small">{fmtDate(x.at)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {wrote.length > 0 && (
        <section className="card" id="replies">
          <h3>They wrote back</h3>
          {wrote.map((b) => (
            <div key={b.id} className="reply">
              <div className="row gap"><Link href={`/leads/${b.id}`}><b>{b.name}</b></Link><span className="muted small">{fmtDate(b.last_reply_at, true)}</span></div>
              <p className="snippet">{b.last_reply_snippet}</p>
              <div className="row gap">
                <a className="btn small primary" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/u/0/#search/${encodeURIComponent("from:" + (b.email || ""))}`}>Reply in Gmail</a>
                <ActionButton className="btn small ghost" action={markHandled.bind(null, b.id)} label="Mark answered" />
              </div>
            </div>
          ))}
        </section>
      )}

      {waiting.length > 0 && (
        <section className="card" id="waiting">
          <h3>Waiting to send</h3>
          <ul className="wk">
            {waiting.map((b) => {
              const site = leadTrack(b).key === "sites";
              return (
                <li key={b.id}>
                  <div>
                    <Link href={`/leads/${b.id}`} className="wk-name">{b.name}</Link>
                    <span className="muted small">{[b.category, b.city].filter(Boolean).join(" in ")}</span>
                    {!site && <span className="pill">Demo, not a site</span>}
                  </div>
                  <span className="small">{b.ok_to_send ? approvedState(s) : <Link href={`/leads/${b.id}`}>Not approved yet</Link>}</span>
                  <a className="btn" href={previewUrl(b)} target="_blank" rel="noreferrer">See the {site ? "site" : "demo"}</a>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {out.length > 0 && (
        <section className="card" id="sent">
          <h3>Sent</h3>
          <ul className="wk sent">
            {out.map((b) => (
              <li key={b.id}>
                <div><Link href={`/leads/${b.id}`} className="wk-name">{b.name}</Link><span className="muted small">Emailed {fmtDate(b.contacted_at)}{b.views ? `, opened ${s1(b.views, "time")}` : ""}</span></div>
                <span className="small">{followUpState(b, s, FIRST_SEND)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
