import { checkDecision } from "@/lib/sign";
import { logEvent, one, run } from "@/lib/db";
import { setStatus } from "@/lib/businesses";
import { appUrl } from "@/lib/settings";
import { checkEmail } from "@/lib/email-gate";
import { PASS_SCORE } from "@/lib/ready";
import type { Business } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Website Sales", robots: { index: false } };

// One-tap Approve / Skip from the daily email. The link is signed, so no login is needed.
export default async function Decide({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const q = await searchParams;
  const id = Number(q.id);
  const act = q.do;
  const found = id ? await one<Business>("SELECT * FROM businesses WHERE id=?", [id]) : null;
  const b = checkDecision(found, act, Number(q.exp), q.sig || "") ? found : null;
  let title = "This link has expired";
  let body = "That sample has been replaced or the link is over a week old. Open the app to see the current ones.";
  if (b) {
    const issue = act === "approve" ? await checkEmail(b) : null;
    if (b.status !== "approved") {
      title = `${b.name} was already handled`;
      body = "Nothing changed.";
    } else if (act === "approve") {
      if (b.qa_status !== "passed" || (b.qa_score ?? 0) < PASS_SCORE) {
        title = `${b.name} can't be sent`;
        body = "It didn't pass the quality check, so it stays held back.";
      } else if (issue) {
        title = `${b.name} can't be emailed yet`;
        body = `${issue.reason[0].toUpperCase()}${issue.reason.slice(1)}. Fix it on its page in the app.`;
      } else {
        if (!b.ok_to_send) {
          await run("UPDATE businesses SET ok_to_send=1, updated_at=datetime('now') WHERE id=?", [id]);
          await logEvent(id, "you_approved", "You approved the sample from the daily email");
        }
        title = `Approved: ${b.name}`;
        body = `It goes to ${b.email} within the hour (weekdays, 9 AM to 5 PM).`;
      }
    } else {
      await setStatus(id, "removed", "You skipped it from the daily email");
      title = `Skipped: ${b.name}`;
      body = "It won't be sent.";
    }
  }
  return (
    <main style={{ fontFamily: "system-ui, -apple-system, sans-serif", maxWidth: 440, margin: "18vh auto", padding: "0 24px", color: "#111" }}>
      <h1 style={{ fontSize: 26, lineHeight: 1.2, margin: "0 0 10px" }}>{title}</h1>
      <p style={{ fontSize: 17, color: "#444", margin: "0 0 28px" }}>{body}</p>
      <a href={`${appUrl()}/pipeline?stage=ready`} style={{ color: "#1a56db", fontSize: 16 }}>Open Website Sales</a>
    </main>
  );
}
