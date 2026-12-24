import { redirect } from "next/navigation";
import { checkApproveAll, sign } from "@/lib/sign";
import { appUrl, getSettings } from "@/lib/settings";
import { approveAll, readySplit } from "@/lib/ready";
import { inSendWindow, whenItSends } from "@/lib/clock";
import { previewUrl } from "@/lib/template";

export const dynamic = "force-dynamic";
export const metadata = { title: "Approve all | Website Sales", robots: { index: false } };

/** The one tap. The signed link is checked again here, since this is what really sends. */
async function send(form: FormData) {
  "use server";
  const exp = Number(form.get("exp"));
  if (!checkApproveAll(exp, String(form.get("sig") || ""))) redirect("/r/all");
  const r = await approveAll("the Monday brief");
  const emailed = r.sent?.emailed ?? 0;
  const tests = r.sent?.tests ?? 0;
  const done = `${r.approved.length}.${emailed}.${tests}.${r.sent?.errors.length ?? 0}`;
  redirect(`/r/all?done=${done}&ok=${sign(`done:${done}`)}`);
}

// Approve all from the Monday brief. No login: the link is signed. Opening it sends nothing, because mail apps and
// link scanners open links on their own; the button does.
export default async function ApproveAllPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const q = await searchParams;
  const wrap = (children: React.ReactNode) => (
    <main style={{ fontFamily: "system-ui, -apple-system, sans-serif", maxWidth: 480, margin: "0 auto", padding: "max(9vh, 32px) 22px 60px", color: "#111" }}>
      {children}
      <p style={{ margin: "30px 0 0" }}><a href={`${appUrl()}/pipeline?stage=ready`} style={{ color: "#1a56db", fontSize: 16 }}>Open Website Sales</a></p>
    </main>
  );
  const h1 = { fontSize: 28, lineHeight: 1.15, letterSpacing: "-0.02em", margin: "0 0 10px" } as const;
  const p = { fontSize: 17, lineHeight: 1.5, color: "#444", margin: "0 0 22px" } as const;

  if (q.done && q.ok === sign(`done:${q.done}`)) {
    const [n, emailed, tests, errors] = q.done.split(".").map(Number);
    const waiting = Math.max(0, n - emailed - tests - errors);
    return wrap(
      <>
        <h1 style={h1}>{n ? `Approved ${n === 1 ? "1 sample" : `all ${n} samples`}` : "Nothing was waiting"}</h1>
        <p style={p}>
          {emailed ? `${emailed} emailed just now. ` : ""}
          {tests ? `${tests} sent to you as practice emails. ` : ""}
          {waiting ? `${waiting} ${emailed ? "more " : ""}${waiting === 1 ? "goes" : "go"} out ${whenItSends()}. ` : ""}
          {errors ? `${errors} couldn't be sent; the reason is on the lead's page.` : ""}
        </p>
      </>,
    );
  }

  const exp = Number(q.exp);
  if (!checkApproveAll(exp, q.sig || ""))
    return wrap(
      <>
        <h1 style={h1}>This link has expired</h1>
        <p style={p}>Use the newest brief, or approve from the app.</p>
      </>,
    );

  const { go, out, held } = await readySplit();
  const live = (await getSettings()).live_sending === "1";
  return wrap(
    <>
      <h1 style={h1}>{go.length ? `Approve ${go.length === 1 ? "1 sample" : `all ${go.length} samples`}?` : "Nothing to approve right now"}</h1>
      {go.length > 0 && (
        <>
          <p style={p}>
            {live ? "Each business gets one email with the link to its sample" : "Practice mode is on, so these come to you instead of the businesses"}
            {live ? (inSendWindow() ? ", starting now." : `, ${whenItSends()}.`) : "."}
          </p>
          <ul style={{ listStyle: "none", padding: 0, margin: "0 0 22px", borderTop: "1px solid #e5e5e5" }}>
            {go.map((b) => (
              <li key={b.id} style={{ borderBottom: "1px solid #e5e5e5", padding: "12px 0", display: "flex", justifyContent: "space-between", gap: 14, alignItems: "baseline" }}>
                <span style={{ minWidth: 0 }}>
                  <b style={{ fontSize: 16 }}>{b.name}</b>
                  <span style={{ display: "block", color: "#666", fontSize: 14, overflowWrap: "anywhere" }}>{b.email} ({b.qa_score}/10)</span>
                </span>
                <a href={previewUrl(b)} style={{ color: "#1a56db", fontSize: 15, flex: "none" }}>See it</a>
              </li>
            ))}
          </ul>
          <form action={send}>
            <input type="hidden" name="exp" value={exp} />
            <input type="hidden" name="sig" value={q.sig} />
            <button style={{ width: "100%", minHeight: 54, border: 0, borderRadius: 12, background: "#111", color: "#fff", fontSize: 17, fontWeight: 650, cursor: "pointer" }}>
              Approve {go.length === 1 ? "it" : `all ${go.length}`}
            </button>
          </form>
        </>
      )}
      {out.length + held.length > 0 && (
        <section style={{ marginTop: 34 }}>
          <h2 style={{ fontSize: 17, margin: "0 0 4px" }}>Not included ({out.length + held.length})</h2>
          {[...out.map(({ b, issue }) => ({ b, reason: `${issue.reason}.` })), ...held.map(({ b, reason }) => ({ b, reason: reason.length > 240 ? `${reason.slice(0, 240)}…` : reason }))].map(({ b, reason }) => (
            <p key={b.id} style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.45, color: "#555" }}>
              <b style={{ color: "#111" }}>{b.name}</b>: {reason}
            </p>
          ))}
        </section>
      )}
    </>,
  );
}
