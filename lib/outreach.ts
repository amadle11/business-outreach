import { escapeHtml, fill, vars } from "./template";
import { leadTrack } from "./tracks";
import { appUrl, mailingAddressText, type Settings } from "./settings";
import type { Business } from "./types";

export function unsubscribeUrl(b: Business) {
  return `${appUrl()}/u/${b.token}`;
}

/** The opt-out line with the mailing address, on every email unless it is switched off in Settings. */
export function complianceFooter(b: Business, s: Settings) {
  if (s.email_optout_line !== "1") return { text: "", html: "" };
  const addr = mailingAddressText(s);
  const line = `Not for you? Just reply "stop" and I won't email again.${addr ? ` ${s.my_name}, ${addr}` : ""}`;
  return {
    text: `\n\n${line}`,
    html: `<p style="margin:22px 0 0;font-size:12px;color:#777">${escapeHtml(line)}</p>`,
  };
}

function linkify(htmlEscaped: string) {
  return htmlEscaped.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
}

export function composeEmail(b: Business, s: Settings, kind: "first" | "followup" = "first") {
  const v = vars(b, s, kind === "first" ? "email" : "followup");
  const track = leadTrack(b).key;
  const which = kind === "followup" ? (track === "sites" ? "" : "_ops") : track !== "sites" ? `_${track}` : b.lead_type === "outdated" ? "_outdated" : "";
  const part = kind === "followup" ? "followup" : "email";
  const subject = fill(s[`${part}_subject${which}`], v);
  const body = fill(s[`${part}_body${which}`], v);
  const footer = complianceFooter(b, s);
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#222;max-width:600px">` +
    body
      .split(/\n{2,}/)
      .map((p) => {
        // A paragraph that is just the sample link shows as a plain text link instead of a raw URL.
        if (p.trim() === v.preview_url)
          return `<p style="margin:0 0 18px"><a href="${v.preview_url}" style="font-weight:bold;color:#1a56db">${track === "sites" ? "See your new website" : "Open the demo"}</a></p>`;
        return `<p style="margin:0 0 14px">${linkify(escapeHtml(p)).replace(/\n/g, "<br>")}</p>`;
      })
      .join("") +
    footer.html +
    `</div>`;
  return { subject, text: body + footer.text, html };
}
