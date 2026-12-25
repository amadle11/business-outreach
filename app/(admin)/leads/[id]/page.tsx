import Link from "next/link";
import { notFound } from "next/navigation";
import { getBusiness, channelFor } from "@/lib/businesses";
import { all, one } from "@/lib/db";
import { checkEmail } from "@/lib/email-gate";
import { fmtDate } from "@/lib/format";
import { PROFILES } from "@/lib/profiles";
import { getSettings } from "@/lib/settings";
import { composeEmail, postcardBackMessage } from "@/lib/outreach";
import { fill, previewUrl, vars } from "@/lib/template";
import { STAGES, stageIndex, stageOf } from "@/lib/stages";
import { parseJson, STATUSES, STATUS_LABEL, type EventRow, type Review } from "@/lib/types";
import {
  approveLeads,
  confirmEmail,
  logCall,
  markHandled,
  markStatus,
  removeLeads,
  saveLead,
  sendOne,
  unreviewLeads,
} from "../../actions";
import ActionButton from "@/components/ActionButton";
import SampleReview from "@/components/SampleReview";
import { onHold } from "@/lib/clock";
import { isShown } from "@/lib/ready";
import { EventIcon, Icon, ICONS } from "@/components/icons";

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const found = await getBusiness(Number((await params).id));
  if (!found) notFound();
  // A sample that hasn't passed the quality check isn't shown: to you it's still being built.
  const b = found.status === "approved" && !isShown(found) ? { ...found, status: "queued" as const, custom_html: null, qa_status: null, qa_notes: null, build_error: null } : found;
  const s = await getSettings();
  const issue = await checkEmail(b);
  const events = await all<EventRow>("SELECT * FROM events WHERE business_id=? ORDER BY id DESC", [b.id]);
  const redesigns = await all<{ id: number; note: string; changed: string | null; created_at: string }>("SELECT * FROM redesigns WHERE business_id=? ORDER BY id DESC", [b.id]);
  const hasShots = !!(await one("SELECT 1 FROM shots WHERE business_id=? AND kind='desktop'", [b.id]));
  const reviews = parseJson<Review[]>(b.reviews, []);
  const hours = parseJson<string[]>(b.hours, []);
  const socials = parseJson<string[]>(b.socials, []);
  const issues = parseJson<string[]>(b.site_issues, []);
  const ch = (b.channel as ReturnType<typeof channelFor> | null) ?? channelFor(b, s.outreach_mode);
  const email = composeEmail(b, s);
  const script = fill(b.lead_type === "outdated" ? s.call_script_outdated : s.call_script, vars(b, s, "sms"));
  const stage = stageOf(b.status);
  const idx = stageIndex(b.status);
  const trackStages = STAGES.filter((x) => x.key !== "closed");
  const tel = b.phone ? `tel:${b.phone.replace(/[^\d+]/g, "")}` : null;
  const gmail = `https://mail.google.com/mail/u/0/#search/${encodeURIComponent("from:" + (b.email || b.name))}`;
  const site = b.lead_type === "outdated" ? b.listed_website : null;

  const next = (() => {
    switch (b.status) {
      case "new":
        return {
          k: "Step 1 · Recommended",
          t: "Worth pitching?",
          d: "Approve it and a custom homepage gets researched and built, usually within the hour.",
          a: (
            <>
              <ActionButton className="btn" action={removeLeads.bind(null, [b.id])} label="Not a fit" />
              <ActionButton className="btn accent" action={approveLeads.bind(null, [b.id])} label="Approve and build" busyLabel="Queuing…" />
            </>
          ),
        };
      case "queued":
        return {
          k: "Step 2 · Building",
          t: b.redesign_note ? "Being redesigned from your note" : "Their homepage is being built",
          d: b.build_error ? `Last try hit a snag (${b.build_error}). It retries automatically.` : b.redesign_note ? `Your note: ${b.redesign_note}` : "Researching the business and designing the page. Check back in a bit.",
          a: (
            <>
              <ActionButton className="btn" action={unreviewLeads.bind(null, [b.id])} label="Cancel" />
            </>
          ),
        };
      case "approved":
        return {
          k: "Step 3 · Ready",
          t: ch === "email" ? "Look over the sample, then make the call" : ch === "call" ? "Check the homepage, then add to your call list" : "Ready to send",
          d: ch === "email" && onHold() ? "Holiday hold: nothing is sent before Tuesday, January 5. Approve now and it goes out then." : ch === "none" ? "No email or phone yet. Add one under Details." : s.live_sending === "1" ? "Live mode: this goes to the business." : "Practice mode: the email comes to you instead.",
          a: (
            <>
              {!b.is_sample && b.custom_html && <SampleReview id={b.id} name={b.name} approved={!!b.ok_to_send} canApprove={b.qa_status === "passed"} />}
              {(ch === "call" || !onHold()) && <ActionButton className="btn accent" action={sendOne.bind(null, b.id)} label={ch === "call" ? "Add to call list" : "Send now"} busyLabel="Sending…" />}
            </>
          ),
        };
      case "to_call":
        return {
          k: "Step 4 · Reached out",
          t: `Give them a call${b.phone ? ` at ${b.phone}` : ""}`,
          d: "Your script is below. Log how it went after.",
          a: (
            <>
              <Link className="btn" href="/calls">Open call list</Link>
              {tel && <a className="btn accent" href={tel}><Icon d={ICONS.calls} size={15} /> Call</a>}
            </>
          ),
        };
      case "contacted":
        return {
          k: "Step 4 · Reached out",
          t: "Waiting to hear back",
          d: `Contacted ${fmtDate(b.contacted_at)}.${b.views + b.scans ? ` They've opened your site ${b.views + b.scans}×.` : ""} Replies in Gmail show up here automatically.`,
          a: tel ? <a className="btn" href={tel}><Icon d={ICONS.calls} size={15} /> Call them</a> : null,
        };
      case "replied":
      case "talking":
        return {
          k: "Step 5 · Replied",
          t: b.needs_response ? "They wrote back. Your move." : "You're talking",
          d: b.last_reply_snippet ? `“${b.last_reply_snippet.slice(0, 140)}${b.last_reply_snippet.length > 140 ? "…" : ""}”` : "Keep the conversation going.",
          a: (
            <>
              {b.needs_response ? <ActionButton className="btn" action={markHandled.bind(null, b.id)} label="Mark answered" /> : null}
              <ActionButton className="btn" action={markStatus.bind(null, b.id, "lost")} label="Mark lost" />
              <ActionButton className="btn" action={markStatus.bind(null, b.id, "won")} label="Mark won" />
              <a className="btn accent" href={gmail} target="_blank" rel="noreferrer">Reply in Gmail</a>
            </>
          ),
        };
      case "won":
        return { k: "Won", t: "Customer", d: b.deal_value ? `$${b.deal_value} deal.` : "Add the deal value under Details.", a: null };
      default:
        return {
          k: "Closed",
          t: STATUS_LABEL[b.status] ?? b.status,
          d: "Not in the active pipeline.",
          a: b.status !== "opted_out" ? <ActionButton className="btn" action={unreviewLeads.bind(null, [b.id])} label="Move back to Recommended" /> : null,
        };
    }
  })();

  return (
    <div className="stack lg">
      <div>
        <div className="crumbs">
          <Link href="/pipeline">Pipeline</Link> / {stage ? <Link href={`/pipeline?stage=${stage.key}`}>{stage.label}</Link> : STATUS_LABEL[b.status]}
        </div>
        <div className="row gap wrap">
          <h1 style={{ margin: 0, fontSize: 30, fontWeight: 650, letterSpacing: "-0.035em" }}>{b.name}</h1>
          {b.lead_type === "outdated" ? <span className="pill red">Outdated site</span> : <span className="pill orange">No website</span>}
          {b.needs_response ? <span className="pill red">needs your reply</span> : null}
          {b.is_sample ? <span className="pill">sample</span> : null}
        </div>
        <div className="muted" style={{ marginTop: 6 }}>
          {[b.category, b.city, b.rating ? `★ ${b.rating.toFixed(1)} (${b.review_count} reviews)` : null].filter(Boolean).join(" · ")}
        </div>

        {idx >= 0 && stage?.key !== "closed" && (
          <div className="track">
            {trackStages.map((x, i) => (
              <span key={x.key} style={{ display: "contents" }}>
                {i > 0 && <span className={i <= idx ? "bar done" : "bar"} />}
                <span className={i < idx ? "st done" : i === idx ? "st cur" : "st"}>
                  <i>{i < idx ? "✓" : i + 1}</i>
                  <span>{x.label}</span>
                </span>
              </span>
            ))}
          </div>
        )}

        <div className="nextstep" style={{ marginTop: idx >= 0 && stage?.key !== "closed" ? 0 : 20 }}>
          <div className="tx">
            <small>{next.k}</small>
            <b>{next.t}</b>
            <span>{next.d}</span>
          </div>
          <div className="row gap wrap">{next.a}</div>
        </div>
      </div>

      <div className="bigba">
        <div>
          <div className="ba-label">
            Their site today
            {site && <a href={site} target="_blank" rel="noreferrer">{site.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")} ↗</a>}
          </div>
          {!site ? (
            <div className="frame none"><div><b>No website</b>They only have a Google listing{socials.length ? " and social pages" : ""}.</div></div>
          ) : hasShots ? (
            <div className="shots-pair" style={{ gridTemplateColumns: "1fr 110px" }}>
              <a className="frame" href={`/api/shot?id=${b.id}&kind=desktop`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/shot?id=${b.id}&kind=desktop`} alt="Their site on a computer" />
              </a>
              <a className="frame phone" href={`/api/shot?id=${b.id}&kind=mobile`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/shot?id=${b.id}&kind=mobile`} alt="Their site on a phone" />
              </a>
            </div>
          ) : (
            <div className="frame none"><div><b>Screenshot coming</b>Taken within the hour.</div></div>
          )}
          {issues.length > 0 && <ul className="issues">{issues.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
        <div>
          <div className="ba-label after">
            The sample we built{b.qa_score ? ` (scored ${b.qa_score}/10)` : ""}
            {b.custom_html && <a href={previewUrl(b)} target="_blank" rel="noreferrer">open full page ↗</a>}
          </div>
          {b.status === "queued" ? (
            <div className="frame building"><div><b>Building…</b>Researching and designing</div></div>
          ) : !b.custom_html ? (
            <div className="frame none"><div><b>Not built yet</b>{b.qa_status === "failed" ? b.qa_notes?.slice(0, 160) : "Approve the lead and its own design gets made."}</div></div>
          ) : (
            <a className="frame" href={`/p/${b.slug}`} target="_blank" rel="noreferrer">
              <iframe src={`/p/${b.slug}`} title="Our homepage" tabIndex={-1} />
            </a>
          )}
        </div>
      </div>

      <div className="split">
        <div className="stack">
          {b.last_reply_snippet && (
            <div className="card">
              <h3>Their last reply <span className="muted small">{fmtDate(b.last_reply_at, true)}</span></h3>
              <p className="snippet" style={{ margin: 0 }}>{b.last_reply_snippet}</p>
            </div>
          )}

          {ch === "call" || b.status === "to_call" ? (
            <div className="card">
              <h3>Call script</h3>
              <pre className="emailpre">{script}</pre>
            </div>
          ) : ch === "postcard" ? (
            <div className="card">
              <h3>{b.contacted_at ? "Postcard they got" : "Postcard they'll get"}</h3>
              <pre className="emailpre">{postcardBackMessage(b, s)}</pre>
              <p className="small"><Link href={`/leads/${b.id}/postcard`}>See front and back</Link></p>
            </div>
          ) : (
            <div className="card">
              <h3>{b.contacted_at ? "Email they got" : "Email they'll get"}</h3>
              <div className="mail">
                <div className="hd">
                  <div><span className="muted">To</span> <b>{b.email || "no email yet"}</b></div>
                  <div><span className="muted">Subject</span> <b>{email.subject}</b></div>
                </div>
                <div className="bd"><pre className="emailpre">{email.text}</pre></div>
              </div>
              <p className="muted small" style={{ marginBottom: 0 }}>Edit the wording for everyone in <Link href="/settings#templates">Settings</Link>.</p>
            </div>
          )}

          <form action={logCall} className="card form">
            <h3>Log a call or text</h3>
            <input type="hidden" name="id" value={b.id} />
            <div className="row gap wrap">
              <label style={{ flex: 1, minWidth: 180 }}>How it went
                <select name="outcome">
                  <option>Talked, interested</option>
                  <option>Left voicemail</option>
                  <option>No answer</option>
                  <option>They called me</option>
                  <option>Not interested</option>
                  <option>Sold</option>
                </select>
              </label>
              <label style={{ flex: 1, minWidth: 160 }}>Follow up on <input type="date" name="follow_up_at" /></label>
            </div>
            <label>Note <textarea name="note" rows={2} placeholder="What did they say?" style={{ fontFamily: "inherit", fontSize: 14 }} /></label>
            <button className="btn primary">Log it</button>
          </form>

          <div className="card">
            <h3>Activity</h3>
            {events.length === 0 && <p className="muted small" style={{ margin: 0 }}>Nothing yet.</p>}
            <ul className="feed">
              {events.map((e) => (
                <li key={e.id}>
                  <EventIcon type={e.type} />
                  <span>{e.detail}<span className="when">{fmtDate(e.created_at, true)}</span></span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <h3>Details</h3>
            <dl className="kv">
              <dt>Phone</dt><dd>{tel ? <a href={tel}>{b.phone}</a> : <span className="muted">none</span>}</dd>
              <dt>Email</dt><dd>
                {b.email || <span className="muted">none found</span>}
                {b.email && issue && <div className="small err">Can&apos;t be used yet: {issue.reason}.</div>}
                {issue?.canConfirm && <ActionButton className="btn small" action={confirmEmail.bind(null, b.id)} label="The address is right" />}
              </dd>
              <dt>Address</dt><dd>{b.address || <span className="muted">none</span>}</dd>
              <dt>Reach by</dt><dd>{ch === "none" ? <span className="err">no email or phone</span> : ch}</dd>
              {socials.length > 0 && <><dt>Social</dt><dd>{socials.map((x) => <div key={x}><a href={x} target="_blank" rel="noreferrer">{x.replace(/^https?:\/\/(www\.)?/, "")}</a></div>)}</dd></>}
              {b.maps_url && <><dt>Google</dt><dd><a href={b.maps_url} target="_blank" rel="noreferrer">Maps listing ↗</a></dd></>}
              <dt>Engagement</dt><dd>{b.views} site views · {b.scans} QR scans</dd>
              {b.follow_up_at && <><dt>Follow up</dt><dd>{fmtDate(b.follow_up_at)}</dd></>}
              <dt>Found</dt><dd>{fmtDate(b.created_at)}{b.search_query ? ` via “${b.search_query}”` : ""}</dd>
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
              <div className="row gap">
                <label style={{ flex: 1 }}>Follow up on <input type="date" name="follow_up_at" defaultValue={b.follow_up_at ?? ""} /></label>
                <label style={{ flex: 1 }}>Deal ($) <input type="number" name="deal_value" defaultValue={b.deal_value ?? ""} /></label>
              </div>
              <label>Postcard style
                <select name="profile" defaultValue={b.profile ?? "default"}>
                  {PROFILES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
              </label>
              <label>Status
                <select name="status" defaultValue={b.status}>
                  {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                </select>
              </label>
              <label>Notes <textarea name="notes" rows={3} defaultValue={b.notes ?? ""} style={{ fontFamily: "inherit", fontSize: 14 }} /></label>
              <button className="btn primary">Save</button>
            </form>
          </details>

          {redesigns.length > 0 && (
            <div className="card">
              <h3>Redesigns</h3>
              {redesigns.map((r) => (
                <p key={r.id} className="small"><b>You asked:</b> {r.note}<br /><b>What changed:</b> {r.changed ?? "being rebuilt now"} <span className="muted">({fmtDate(r.created_at)})</span></p>
              ))}
            </div>
          )}

          {b.design_brief && (
            <div className="card">
              <h3>Design brief</h3>
              <p className="small" style={{ margin: 0 }}>{b.design_brief}</p>
            </div>
          )}

          {b.build_notes && (
            <details className="card collapse">
              <summary>How the homepage was built</summary>
              <p className="small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{b.build_notes}</p>
            </details>
          )}

          {(hours.length > 0 || reviews.length > 0) && (
            <details className="card collapse">
              <summary>Hours and reviews</summary>
              {hours.length > 0 && <ul className="small plain">{hours.map((h) => <li key={h}>{h}</li>)}</ul>}
              {reviews.map((r, i) => (
                <p key={i} className="review-q"><b>{"★".repeat(Math.round(r.rating))}</b> {r.text} <span className="muted">· {r.author}, {r.when}</span></p>
              ))}
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
