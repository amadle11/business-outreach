import { appUrl, getSettings, setupProblems } from "@/lib/settings";
import { PLACEHOLDERS } from "@/lib/template";
import { lobMode } from "@/lib/postcard";
import { gmailConfigured } from "@/lib/mail";
import { clearSamples, loadSampleLeads, saveSettings } from "../actions";
import { PageHead } from "@/components/Nav";
import ActionButton from "@/components/ActionButton";
import TemplateEditor from "./TemplateEditor";

function Saved({ on }: { on: boolean }) {
  return on ? <span className="pill green">Saved</span> : null;
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const s = await getSettings();
  const { saved } = await searchParams;
  const probs = setupProblems(s);
  const env = [
    ["Google Places (lead search)", !!process.env.GOOGLE_PLACES_API_KEY],
    ["Gmail (send + reply tracking)", gmailConfigured()],
    [`Lob (postcards, ${lobMode()} key)`, lobMode() !== "none"],
    ["Cron secret (weekly/daily automation)", !!process.env.CRON_SECRET],
    ["Public app URL", appUrl().startsWith("https://")],
  ] as const;

  return (
    <>
    <PageHead title="Settings" sub="Your info, the wording businesses see, and where to search." />
    <div className="settings-grid">
      <nav className="settings-nav">
        <a href="#connections">Connections</a>
        <a href="#you">About you</a>
        <a href="#templates">Wording</a>
        <a href="#search">Lead search</a>
        <a href="#sending">Sending</a>
        <a href="#practice">Practice data</a>
      </nav>
    <div className="stack">
      <div className="card" id="connections">
        <h3>Connections</h3>
        <div className="conns">
          {env.map(([label, ok]) => (
            <span key={label} className={ok ? "conn ok" : "conn"}><i />{label}</span>
          ))}
        </div>
        <p className="muted small">These are set as environment variables where the app is hosted (see README).</p>
      </div>

      <form action={saveSettings} className="card form" id="you">
        <input type="hidden" name="_section" value="you" />
        <h3>About you <Saved on={saved === "you"} /></h3>
        <div className="row gap">
          <label style={{ flex: 1 }}>Your name <input name="my_name" defaultValue={s.my_name} /></label>
          <label style={{ flex: 1 }}>Your phone <input name="my_phone" defaultValue={s.my_phone} placeholder="(609) 555-1234" /></label>
        </div>
        <div className="row gap">
          <label style={{ flex: 1 }}>Your local line (most towns) <input name="my_area" defaultValue={s.my_area} /></label>
          <label style={{ flex: 1 }}>Your local line (shore towns) <input name="my_area_shore" defaultValue={s.my_area_shore} /></label>
        </div>
        <label>Shore towns (one per line; businesses here get the shore line)
          <textarea name="shore_towns" rows={4} defaultValue={s.shore_towns} />
        </label>
        <label>Email shown on postcards (leave blank to use your Gmail) <input name="my_email" defaultValue={s.my_email} /></label>
        <div className="row gap">
          <label style={{ flex: 1 }}>Site price ($) <input name="site_price" defaultValue={s.site_price} /></label>
          <label style={{ flex: 1 }}>Hosting per month ($) <input name="hosting_price" defaultValue={s.hosting_price} /></label>
        </div>
        <button className="btn primary">Save</button>
      </form>

      <form action={saveSettings} className="card form" id="templates">
        <input type="hidden" name="_section" value="templates" />
        <input type="hidden" name="_checkboxes" value="followup_enabled" />
        <h3>Email, call script, text &amp; postcard wording <Saved on={saved === "templates"} /></h3>
        <p className="muted small">
          Use these placeholders and they&apos;ll be filled in for each business:{" "}
          {PLACEHOLDERS.map(([k, d]) => (
            <code key={k} title={d}>{`{{${k}}}`} </code>
          ))}
          . Nothing else is added to the email.
        </p>
        <TemplateEditor
          initial={{
            email_subject: s.email_subject,
            email_body: s.email_body,
            followup_subject: s.followup_subject,
            followup_body: s.followup_body,
            postcard_message: s.postcard_message,
            call_script: s.call_script,
            email_subject_outdated: s.email_subject_outdated,
            email_body_outdated: s.email_body_outdated,
            call_script_outdated: s.call_script_outdated,
            sms_message: s.sms_message,
          }}
          settings={{ my_name: s.my_name, my_phone: s.my_phone, my_area: s.my_area, site_price: s.site_price, hosting_price: s.hosting_price }}
          followupEnabled={s.followup_enabled === "1"}
          followupDays={s.followup_days}
        />
        <button className="btn primary">Save wording</button>
      </form>

      <form action={saveSettings} className="card form" id="search">
        <input type="hidden" name="_section" value="search" />
        <h3>Lead search <Saved on={saved === "search"} /></h3>
        <div className="row gap">
          <label style={{ flex: 1 }}>Towns (one per line)
            <textarea name="towns" rows={8} defaultValue={s.towns} />
          </label>
          <label style={{ flex: 1 }}>Business types (one per line)
            <textarea name="categories" rows={8} defaultValue={s.categories} />
          </label>
        </div>
        <div className="row gap">
          <label style={{ flex: 1 }}>Max new leads per week <input type="number" name="weekly_lead_cap" defaultValue={s.weekly_lead_cap} /></label>
          <label style={{ flex: 1 }}>Skip businesses with fewer than N reviews <input type="number" name="min_reviews" defaultValue={s.min_reviews} /></label>
        </div>
        <div className="row gap">
          <label style={{ flex: 2 }}>Look for
            <select name="lead_types" defaultValue={s.lead_types}>
              <option value="outdated">Businesses with an outdated or broken website</option>
              <option value="no_site">Businesses with no website</option>
              <option value="both">Both</option>
            </select>
          </label>
          <label style={{ flex: 1 }}>Only keep sites scoring at least (0–100) <input type="number" name="min_outdated_score" defaultValue={s.min_outdated_score} /></label>
        </div>
        <p className="muted small">
          Each week the search picks up where it left off, working through every town × type combination, and stops once it has enough
          new leads. Facebook, Instagram, Yelp and ordering-app pages don&apos;t count as a website. For businesses that have a site, it
          checks the homepage and contact page: phone-friendliness, https, copyright year, old tech, placeholder text, hacked/spam
          content, and any email address. Higher score = more outdated.
        </p>
        <button className="btn primary">Save</button>
      </form>

      <form action={saveSettings} className="card form" id="sending">
        <input type="hidden" name="_section" value="sending" />
        <input type="hidden" name="_checkboxes" value="live_sending,autopilot,email_optout_line" />
        <h3>Sending <Saved on={saved === "sending"} /></h3>
        <label className="row gap check">
          <input type="checkbox" name="autopilot" defaultChecked={s.autopilot === "1"} />
          <span>
            <b>Autopilot.</b> Each weekday morning it picks the best new leads and builds their samples. Every Monday at
            about 7 AM you get one brief with all the samples that are ready: approve, redesign or skip each one. Only approved
            samples are sent, weekdays 9 AM to 5 PM. Replies are checked every hour and you get an email the moment someone writes back.
          </span>
        </label>
        <label>Homepages to build per weekday
          <input type="number" name="daily_builds" min={1} max={25} defaultValue={s.daily_builds} style={{ maxWidth: 120 }} />
        </label>
        <label className="row gap check">
          <input type="checkbox" name="email_optout_line" defaultChecked={s.email_optout_line === "1"} />
          <span>
            Add a small line at the end of emails: Not for you? Just reply &quot;stop&quot; and I won&apos;t email again, with
            the mailing address below. Cold sales emails in the US are expected to include both.
          </span>
        </label>
        <label>Mailing address (street, or a PO box)
          <input name="mailing_address_line1" defaultValue={s.mailing_address_line1} />
        </label>
        <div className="row gap">
          <label style={{ flex: 2 }}>Town<input name="mailing_city" defaultValue={s.mailing_city} /></label>
          <label style={{ flex: 1 }}>State<input name="mailing_state" defaultValue={s.mailing_state} /></label>
          <label style={{ flex: 1 }}>ZIP<input name="mailing_zip" defaultValue={s.mailing_zip} /></label>
        </div>
        <label>How to reach businesses
          <select name="outreach_mode" defaultValue={s.outreach_mode}>
            <option value="call">Email if we found one, otherwise put them on my call list</option>
            <option value="call_all">Put everyone on my call list (no emails)</option>
            <option value="postcard">Email if we found one, otherwise mail a postcard</option>
          </select>
        </label>
        <label className="row gap check">
          <input type="checkbox" name="live_sending" defaultChecked={s.live_sending === "1"} />
          <span>
            <b>Live.</b> When off (practice mode), no business is contacted: every email comes to you instead, and postcards are skipped. Lead search runs either way.
          </span>
        </label>
        {s.live_sending !== "1" && (probs.email.length > 0 || probs.postcard.length > 0) && (
          <p className="small err">Before going live: {[...probs.email, ...probs.postcard].join("; ")}.</p>
        )}
        <button className="btn primary">Save</button>
      </form>

      <div className="card" id="practice">
        <h3>Practice data</h3>
        <p className="muted small" style={{ marginTop: 0 }}>Made-up businesses for trying the flow. Sending to them is always simulated.</p>
        <div className="row gap wrap">
          <ActionButton action={loadSampleLeads} label="Add sample businesses" />
          <ActionButton className="btn ghost danger" action={async () => { "use server"; await clearSamples(); return "Sample businesses removed."; }} label="Remove them" />
        </div>
      </div>
    </div>
    </div>
    </>
  );
}
