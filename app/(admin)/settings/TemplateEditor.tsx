"use client";

import { useState } from "react";

const SAMPLE = {
  business_name: "Bay Avenue Supply", town: "Somers Point", category: "building supply store", preview_url: "https://example.com/p/bay-avenue-supply", current_site: "bayavenuesupply.com",
  local: "I grew up in Wildwood and my mom's in Somers Point",
  site_issues: "• On a phone the page shows up tiny and zoomed out\n• Footer still says © 2016, so it looks abandoned",
};
const TABS = [
  { k: "systems", label: "Systems", s: "email_subject_systems", b: "email_body_systems" },
  { k: "automations", label: "Automations", s: "email_subject_automations", b: "email_body_automations" },
  { k: "ops2", label: "Their follow up", s: "followup_subject_ops", b: "followup_body_ops" },
  { k: "old", label: "Sites: old website", s: "email_subject_outdated", b: "email_body_outdated" },
  { k: "none", label: "Sites: no website", s: "email_subject", b: "email_body" },
  { k: "site2", label: "Sites follow up", s: "followup_subject", b: "followup_body" },
] as const;
export const WORDING_KEYS = TABS.flatMap((t) => [t.s, t.b]);

const fill = (t: string, v: Record<string, string>) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => (k in v ? v[k] : `{{${k}}}`));

export default function TemplateEditor({ initial, settings, followupEnabled, followupDays }: { initial: Record<string, string>; settings: Record<string, string>; followupEnabled: boolean; followupDays: string }) {
  const [t, setT] = useState(initial);
  const [tab, setTab] = useState<(typeof TABS)[number]["k"]>("systems");
  const v = { ...SAMPLE, ...settings };
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setT({ ...t, [k]: e.target.value });
  return (
    <div className="stack">
      <div className="row wrap tabs" role="group" aria-label="Which email">
        {TABS.map((x) => <button key={x.k} type="button" aria-pressed={tab === x.k} className={tab === x.k ? "tab on" : "tab"} onClick={() => setTab(x.k)}>{x.label}</button>)}
      </div>
      {/* Every field stays in the form so saving one tab saves them all. */}
      {TABS.map((x) => (
        <div key={x.k} className="grid2" hidden={tab !== x.k} style={tab !== x.k ? { display: "none" } : undefined}>
          <div className="form">
            <label>Subject <input name={x.s} value={t[x.s]} onChange={set(x.s)} /></label>
            <label>Body <textarea name={x.b} rows={20} value={t[x.b]} onChange={set(x.b)} /></label>
          </div>
          <div className="preview-mail"><b>{fill(t[x.s], v)}</b><pre className="emailpre" style={{ marginTop: 10 }}>{fill(t[x.b], v)}</pre></div>
        </div>
      ))}
      <label className="row gap check"><input type="checkbox" name="followup_enabled" defaultChecked={followupEnabled} /><span>Send one follow up by itself if nobody answers after</span>
        <input type="number" name="followup_days" min="2" max="30" defaultValue={followupDays} style={{ width: 76 }} aria-label="Days before the follow up" /><span>days</span></label>
    </div>
  );
}
