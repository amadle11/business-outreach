import Link from "next/link";
import { notFound } from "next/navigation";
import { getBusiness } from "@/lib/businesses";
import { all, one } from "@/lib/db";
import { checkEmail } from "@/lib/email-gate";
import { fmtDate } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import { composeEmail } from "@/lib/outreach";
import { previewUrl } from "@/lib/template";
import { FIRST_SEND, onHold } from "@/lib/clock";
import { approvedState, followUpState } from "@/lib/flow";
import { isShown } from "@/lib/ready";
import { BUNDLES, canGoLive, leadOffer, SERVICES, SERVICE_STATUS } from "@/lib/offer";
import { missedCallPlan } from "@/lib/missed-call";
import { drafts } from "@/lib/reviews";
import { leadTrack, parseTracks, TRACKS } from "@/lib/tracks";
import { parseJson, STATUSES, STATUS_LABEL, type EventRow, type Review } from "@/lib/types";
import { answerReply, confirmEmail, markHandled, markStatus, saveLead, saveOffer, sendOne, unreviewLeads, writeReplies } from "../../actions";
import ActionButton from "@/components/ActionButton";
import SampleReview from "@/components/SampleReview";
import { EventIcon } from "@/components/icons";

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const found = await getBusiness(Number((await params).id));
  if (!found) notFound();
  // A sample that hasn't passed the quality check isn't shown: to you it's still being built.
  const b = found.status === "approved" && !isShown(found) ? { ...found, status: "queued" as const, custom_html: null, qa_status: null, qa_notes: null, build_error: null } : found;
  const s = await getSettings();
  const track = leadTrack(b), tracks = parseTracks(b.tracks), site = track.key === "sites";
  const issue = await checkEmail(b);
  const events = await all<EventRow>("SELECT * FROM events WHERE business_id=? ORDER BY id DESC LIMIT 60", [b.id]);
  const redesigns = await all<{ id: number; note: string; changed: string | null; created_at: string }>("SELECT * FROM redesigns WHERE business_id=? ORDER BY id DESC", [b.id]);
  const hasShots = !!(await one("SELECT 1 FROM shots WHERE business_id=? AND kind='desktop'", [b.id]));
  const replies = await drafts(b.id);
  const reviews = parseJson<Review[]>(b.reviews, []), hours = parseJson<string[]>(b.hours, []), issues = parseJson<string[]>(b.site_issues, []);
  const email = composeEmail(b, s), offer = leadOffer(b), missed = missedCallPlan(b);
  const gmail = `https://mail.google.com/mail/u/0/#search/${encodeURIComponent("from:" + (b.email || b.name))}`;
  const theirs = b.listed_website;
  const canSee = site ? !!b.custom_html : ["approved", "contacted", "replied", "talking", "won"].includes(b.status);

  const drop = <ActionButton className="btn" action={markStatus.bind(null, b.id, "removed")} label="Not a fit, skip" />;
  const next = ((): { t: string; d: string; a?: React.ReactNode } => {
    switch (b.status) {
      case "new":
        return b.email && !issue
          ? { t: "Waiting for a weekly batch", d: site ? "When it's picked, a website sample gets built and checked first." : `When it's picked, it goes in the batch with the ${track.name} demo.`, a: drop }
          : { t: "Parked", d: issue ? `${issue.reason[0].toUpperCase()}${issue.reason.slice(1)}. Nothing gets built or sent until there's an address that works.` : "No email address.", a: drop };
      case "queued":
        if (found.qa_status === "failed" && found.status === "approved")
          return { t: "Held back", d: `Its sample didn't make it, so Anthony never sees it. ${(found.qa_notes ?? "").slice(0, 200)}`, a: drop };
        return {
          t: b.redesign_note ? "Being redone from your note" : "The sample is being built",
          d: b.redesign_note ? `Your note: ${b.redesign_note}` : "It shows up on Home once it passes the quality check.",
          a: <ActionButton className="btn" action={unreviewLeads.bind(null, [b.id])} label="Take it out of the batch" />,
        };
      case "approved":
        return {
          t: issue ? "Finished, but it can't be emailed" : b.ok_to_send ? "Approved" : "Needs an answer",
          d: issue ? `${issue.reason[0].toUpperCase()}${issue.reason.slice(1)}.` : b.ok_to_send ? `${approvedState(s)}.` : `Goes to ${b.email} once you approve.`,
          a: (
            <>
              {!b.is_sample && <SampleReview id={b.id} name={b.name} approved={!!b.ok_to_send} canApprove={!issue} />}
              {(b.is_sample || (!!b.ok_to_send && !issue && !onHold())) && <ActionButton className="btn accent" action={sendOne.bind(null, b.id)} label={b.is_sample || s.live_sending === "1" ? "Send now" : "Send me a practice copy"} busyLabel="Sending…" />}
            </>
          ),
        };
      case "contacted":
        return { t: "Waiting to hear back", d: `Emailed ${fmtDate(b.contacted_at)}${b.views ? `, opened ${b.views} ${b.views === 1 ? "time" : "times"}` : ""}. ${followUpState(b, s, FIRST_SEND)}.` };
      case "replied":
      case "talking":
        return {
          t: b.needs_response ? "They wrote back" : "You're talking",
          d: b.last_reply_snippet ? `"${b.last_reply_snippet.slice(0, 160)}"` : "Keep the conversation going.",
          a: (
            <>
              {b.needs_response ? <ActionButton className="btn" action={markHandled.bind(null, b.id)} label="Mark answered" /> : null}
              <ActionButton className="btn" action={markStatus.bind(null, b.id, "lost")} label="They said no" />
              <ActionButton className="btn" action={markStatus.bind(null, b.id, "won")} label="They said yes" />
              <a className="btn accent" href={gmail} target="_blank" rel="noreferrer">Reply in Gmail</a>
            </>
          ),
        };
      case "won":
        return { t: "Client", d: "Keep what they have and what it costs under Tracks and services." };
      default:
        return { t: STATUS_LABEL[b.status] ?? "Set aside", d: "Nothing goes out to them.", a: b.status !== "opted_out" ? <ActionButton className="btn" action={unreviewLeads.bind(null, [b.id])} label="Put back with the leads" /> : null };
    }
  })();

  return (
    <div className="stack lg">
      <div>
        <div className="crumbs"><Link href="/leads">Leads</Link></div>
        <div className="row gap wrap">
          <h1 style={{ margin: 0, fontSize: 30, fontWeight: 650, letterSpacing: "-0.035em" }}>{b.name}</h1>
          {tracks.map((k) => <span key={k} className="pill">{TRACKS.find((t) => t.key === k)!.name}</span>)}
          {b.is_sample ? <span className="pill">Made up, for practice</span> : null}
        </div>
        <div className="muted" style={{ marginTop: 6 }}>{[b.category, b.city].filter(Boolean).join(" in ")}{b.rating ? `, ${b.rating.toFixed(1)} stars from ${b.review_count} reviews` : ""}</div>
        <div className="nextstep" style={{ marginTop: 20 }}>
          <div className="tx"><b>{next.t}</b><span>{next.d}</span></div>
          {next.a && <div className="row gap wrap">{next.a}</div>}
        </div>
      </div>

      <div className="bigba">
        <div>
          <div className="ba-head">Their site today {theirs && <a href={theirs} target="_blank" rel="noreferrer">{theirs.replace(/^https?:\/\/(www\.)?/, "").replace(/[/?].*$/, "")}</a>}</div>
          {!theirs ? (
            <div className="frame none"><div><b>No website</b>They only have a Google listing.</div></div>
          ) : hasShots ? (
            <div className="shots-pair" style={{ gridTemplateColumns: "1fr 110px" }}>
              {(["desktop", "mobile"] as const).map((k) => (
                <a key={k} className={k === "mobile" ? "frame phone" : "frame"} href={`/api/shot?id=${b.id}&kind=${k}`} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/shot?id=${b.id}&kind=${k}`} alt={`Their site on a ${k === "mobile" ? "phone" : "computer"}`} />
                </a>
              ))}
            </div>
          ) : (
            <div className="frame none"><div><b>No picture saved</b>Open their address above to see it.</div></div>
          )}
          {site && issues.length > 0 && <ul className="issues">{issues.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
        <div>
          <div className="ba-head">{site ? "The sample" : `The ${track.name} demo`} {canSee && <a href={previewUrl(b)} target="_blank" rel="noreferrer">Open it</a>}</div>
          {canSee ? (
            <a className="frame" href={`/p/${b.slug}`} target="_blank" rel="noreferrer"><iframe src={`/p/${b.slug}`} title={site ? "Our sample" : "Our demo"} tabIndex={-1} /></a>
          ) : (
            <div className="frame none"><div><b>{b.status === "queued" ? "Being built" : "Not made yet"}</b>{b.email ? "It's made when this one is picked for a week." : "There's no address to send it to."}</div></div>
          )}
        </div>
      </div>

      <div className="split">
        <div className="stack">
          <div className="card">
            <h3>{b.contacted_at ? "Email they got" : "Email they'll get"}</h3>
            <div className="mail">
              <div className="hd">
                <div><span className="muted">To</span> <b>{b.email || "no email yet"}</b></div>
                <div><span className="muted">Subject</span> <b>{email.subject}</b></div>
              </div>
              <div className="bd"><pre className="emailpre">{email.text}</pre></div>
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>The wording is the same for everyone on this track. Change it in <Link href="/settings#templates">Settings</Link>.</p>
          </div>

          <form action={saveOffer} className="card form offerform" id="services">
            <input type="hidden" name="id" value={b.id} />
            <h3>Tracks and services</h3>
            <fieldset>
              <legend>Which kinds of work fit them</legend>
              {TRACKS.map((t) => (
                <div key={t.key} className="of-row">
                  <label className="check"><input type="checkbox" name={`track_${t.key}`} defaultChecked={tracks.includes(t.key)} /> <span>{t.name}</span></label>
                  <label className="check"><input type="radio" name="lead" value={t.key} defaultChecked={track.key === t.key} /> <span>Lead with this</span></label>
                </div>
              ))}
            </fieldset>
            <fieldset>
              <legend>Services</legend>
              {SERVICES.map((x) => (
                <label key={x.key} className="of-row"><span>{x.name}{!canGoLive(x.key) && <small>Needs a phone provider before it can go live</small>}</span>
                  <select name={`service_${x.key}`} defaultValue={offer.services[x.key] ?? "none"}>
                    {Object.entries(SERVICE_STATUS).map(([k, v]) => <option key={k} value={k} disabled={k === "live" && !canGoLive(x.key)}>{v}</option>)}
                  </select>
                </label>
              ))}
            </fieldset>
            <div className="of-3">
              <label>Package<select name="bundle" defaultValue={offer.bundle ?? ""}><option value="">None yet</option>{BUNDLES.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></label>
              <label>Price, one time<input name="once" type="number" min="0" inputMode="decimal" defaultValue={offer.once ?? ""} placeholder="Not set" /></label>
              <label>Price, monthly<input name="monthly" type="number" min="0" inputMode="decimal" defaultValue={offer.monthly ?? ""} placeholder="Not set" /></label>
            </div>
            <button className="btn primary">Save</button>
          </form>

          {(replies.length > 0 || reviews.length > 0) && (
            <div className="card" id="review-replies">
              <h3>Review replies</h3>
              <p className="muted small" style={{ marginTop: 0 }}>A reply gets written for each saved Google review and waits here for a yes. Nothing is ever posted from the app: an approved reply is ready to paste.</p>
              {replies.map((r) => (
                <form key={r.id} className="rr">
                  <input type="hidden" name="id" value={r.id} />
                  <p className="small"><b>{r.author}</b>, {r.rating} of 5 stars: {r.said || "(no words, just stars)"}</p>
                  {r.status === "waiting" ? (
                    <><textarea name="draft" rows={3} defaultValue={r.draft} aria-label={`Reply to ${r.author}`} /><div className="row gap"><button className="btn primary small" formAction={answerReply.bind(null, "approved")}>Approve</button><button className="btn small" formAction={answerReply.bind(null, "skipped")}>Skip</button></div></>
                  ) : (
                    <p className="snippet">{r.status === "approved" ? r.draft : "Skipped"} {r.status === "approved" && <span className="pill green">Approved</span>}</p>
                  )}
                </form>
              ))}
              <ActionButton className="btn" action={writeReplies.bind(null, b.id)} label={replies.length ? "Look for new reviews" : "Write the replies"} busyLabel="Writing…" />
            </div>
          )}

          <details className="card collapse">
            <summary>Never Miss a Call: how it would work for them</summary>
            <ol className="small">{missed.steps.map((x) => <li key={x}>{x}</li>)}</ol>
            <p className="snippet">{missed.text}</p>
            <p className="muted small" style={{ margin: 0 }}>Not connected. It needs a phone provider, which costs money, so it waits for Anthony.</p>
          </details>

          <div className="card">
            <h3>Activity</h3>
            {events.length === 0 && <p className="muted small" style={{ margin: 0 }}>Nothing yet.</p>}
            <ul className="feed">{events.map((e) => <li key={e.id}><EventIcon type={e.type} /><span>{e.detail}<span className="when">{fmtDate(e.created_at, true)}</span></span></li>)}</ul>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <h3>Details</h3>
            <dl className="kv">
              <dt>Email</dt><dd>
                {b.email || <span className="muted">none found</span>}
                {b.email && issue && <div className="small err">Can&apos;t be used yet: {issue.reason}.</div>}
                {issue?.canConfirm && <ActionButton className="btn small" action={confirmEmail.bind(null, b.id)} label="The address is right" />}
              </dd>
              <dt>Website</dt><dd>{b.site_call === "good" ? "Good site" : b.site_call === "bad" ? (theirs ? "Bad site" : "None, counts as a bad site") : <span className="muted">Not judged yet</span>}</dd>
              <dt>Phone</dt><dd>{b.phone || <span className="muted">none</span>}</dd>
              <dt>Address</dt><dd>{b.address || <span className="muted">none</span>}</dd>
              {b.maps_url && <><dt>Google</dt><dd><a href={b.maps_url} target="_blank" rel="noreferrer">Maps listing</a></dd></>}
              <dt>Opened</dt><dd>{b.views ? `${b.views} ${b.views === 1 ? "time" : "times"}` : "Not yet"}</dd>
              <dt>Found</dt><dd>{fmtDate(b.created_at)}{b.search_query ? `, searching "${b.search_query}"` : ""}</dd>
              {site && b.qa_score ? <><dt>Quality</dt><dd>{b.qa_score} out of 10</dd></> : null}
            </dl>
          </div>
          <details className="card collapse">
            <summary>Edit details</summary>
            <form action={saveLead} className="form">
              <input type="hidden" name="id" value={b.id} />
              <label>Email <input name="email" defaultValue={b.email ?? ""} placeholder="none found" /></label>
              <label>Phone <input name="phone" defaultValue={b.phone ?? ""} /></label>
              <label>Street <input name="street" defaultValue={b.street ?? ""} /></label>
              <div className="row gap">
                <label style={{ flex: 2 }}>Town <input name="city" defaultValue={b.city ?? ""} /></label>
                <label style={{ flex: 1 }}>State <input name="state" defaultValue={b.state ?? ""} /></label>
                <label style={{ flex: 1.3 }}>ZIP <input name="zip" defaultValue={b.zip ?? ""} /></label>
              </div>
              <label>Status<select name="status" defaultValue={b.status}>{STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}</select></label>
              <label>Notes <textarea name="notes" rows={3} defaultValue={b.notes ?? ""} style={{ fontFamily: "inherit", fontSize: 14 }} /></label>
              <button className="btn primary">Save</button>
            </form>
          </details>
          {redesigns.length > 0 && (
            <div className="card">
              <h3>What you asked for</h3>
              {redesigns.map((r) => <p key={r.id} className="small"><b>You asked:</b> {r.note}<br /><b>What changed:</b> {r.changed ?? "being redone now"} <span className="muted">({fmtDate(r.created_at)})</span></p>)}
            </div>
          )}
          {(b.design_brief || b.build_notes) && (
            <details className="card collapse">
              <summary>How the sample was made</summary>
              <p className="small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{[b.design_brief, b.build_notes].filter(Boolean).join("\n\n")}</p>
            </details>
          )}
          {(hours.length > 0 || reviews.length > 0) && (
            <details className="card collapse">
              <summary>Hours and reviews</summary>
              {hours.length > 0 && <ul className="small plain">{hours.map((h) => <li key={h}>{h}</li>)}</ul>}
              {reviews.map((r, i) => <p key={i} className="review-q"><b>{"★".repeat(Math.round(r.rating))}</b> {r.text} <span className="muted">{r.author}, {r.when}</span></p>)}
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
