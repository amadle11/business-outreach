import { redirect } from "next/navigation";
import { checkDecision, sign } from "@/lib/sign";
import { one } from "@/lib/db";
import { appUrl } from "@/lib/settings";
import { whenItSends } from "@/lib/clock";
import { approveSample, redesignSample, skipSample, type Decision } from "@/lib/decide";
import { NOTE_MAX } from "@/lib/redesigns";
import type { Business } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Website Sales", robots: { index: false } };

const FROM = "the Monday brief";
const EXPIRED: Decision = {
  ok: false,
  title: "This link has expired",
  body: "That sample has been replaced, or the link is from an older brief. Open the app to see the current ones.",
};
const find = (id: number) => (id ? one<Business>("SELECT * FROM businesses WHERE id=?", [id]) : null);

const answer = (r: Decision): never => {
  const said = JSON.stringify([r.title, r.body]);
  redirect(`/r?${new URLSearchParams({ said, ok: sign(`said:${said}`) })}`);
};

/** The Approve or Skip button. The signed link is checked again here, since this is what changes something. */
async function decide(form: FormData) {
  "use server";
  const id = Number(form.get("id"));
  const act = String(form.get("act") || "");
  if ((act !== "approve" && act !== "skip") || !checkDecision(await find(id), act, Number(form.get("exp")), String(form.get("sig") || ""))) return answer(EXPIRED);
  answer(act === "approve" ? await approveSample(id, FROM) : await skipSample(id, FROM));
}

/** The feedback box. The signed link is checked again here, since this is what changes something. */
async function redesign(form: FormData) {
  "use server";
  const id = Number(form.get("id"));
  const exp = String(form.get("exp") || "");
  const sig = String(form.get("sig") || "");
  const ok = checkDecision(await find(id), "redesign", Number(exp), sig);
  const r = ok ? await redesignSample(id, String(form.get("note") || ""), FROM) : EXPIRED;
  // Too short: back to the box. Otherwise the link just died with the old sample, so the answer travels signed.
  if (!r.ok && ok && String(form.get("note") || "").trim().length < 3) redirect(`/r?${new URLSearchParams({ id: String(id), do: "redesign", exp, sig, short: "1" })}`);
  answer(r);
}

// Approve, Redesign and Skip from the Monday brief. The link is signed, so no login is needed. Opening it changes
// nothing: mail apps and link scanners open links on their own, and on Dec 24, 2026 that may have sent an email.
export default async function Decide({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const q = await searchParams;
  const page = (title: string, body: string, more?: React.ReactNode) => (
    <main style={{ fontFamily: "system-ui, -apple-system, sans-serif", maxWidth: 480, margin: "0 auto", padding: "max(12vh, 32px) 22px 60px", color: "#111" }}>
      <h1 style={{ fontSize: 28, lineHeight: 1.15, letterSpacing: "-0.02em", margin: "0 0 10px" }}>{title}</h1>
      <p style={{ fontSize: 17, lineHeight: 1.5, color: "#444", margin: "0 0 26px" }}>{body}</p>
      {more}
      <p style={{ margin: 0 }}><a href={`${appUrl()}/pipeline?stage=ready`} style={{ color: "#1a56db", fontSize: 16 }}>Open Website Sales</a></p>
    </main>
  );

  if (q.said && q.ok === sign(`said:${q.said}`)) {
    const [title, body] = JSON.parse(q.said) as [string, string];
    return page(title, body);
  }

  const id = Number(q.id);
  const b = await find(id);
  if (!b || !checkDecision(b, q.do, Number(q.exp), q.sig || "")) return page(EXPIRED.title, EXPIRED.body);

  if (q.do === "redesign" && b.status === "approved")
    return page(
      `Redesign ${b.name}`,
      "Say what to change. The new version is built around your note and comes back to you to review.",
      <form action={redesign} style={{ margin: "0 0 28px" }}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="exp" value={q.exp} />
        <input type="hidden" name="sig" value={q.sig} />
        <label htmlFor="note" style={{ display: "block", fontSize: 15, fontWeight: 600, margin: "0 0 6px" }}>What should change?</label>
        <textarea
          id="note" name="note" required minLength={3} maxLength={NOTE_MAX} rows={4} aria-describedby={q.short ? "note-err" : undefined}
          style={{ width: "100%", boxSizing: "border-box", font: "inherit", fontSize: 17, lineHeight: 1.45, padding: "12px 14px", border: "1px solid #b9b9c2", borderRadius: 10 }}
        />
        {q.short && <p id="note-err" style={{ color: "#b42318", fontSize: 15, margin: "6px 0 0" }}>A few words are enough, but the builder needs something to go on.</p>}
        <button style={{ width: "100%", minHeight: 54, marginTop: 12, border: 0, borderRadius: 12, background: "#111", color: "#fff", fontSize: 17, fontWeight: 650, cursor: "pointer" }}>
          Send back for a redesign
        </button>
      </form>,
    );

  if (b.status !== "approved" || (q.do !== "approve" && q.do !== "skip")) return page(`${b.name} was already handled`, "Nothing changed.");
  if (q.do === "approve" && b.ok_to_send) return page(`${b.name} is already approved`, `It goes to ${b.email} ${whenItSends()}.`);
  const yes = q.do === "approve";
  return page(
    `${yes ? "Approve" : "Skip"} ${b.name}?`,
    yes ? `Its sample goes to ${b.email} ${whenItSends()}.` : "It won't be sent.",
    <form action={decide} style={{ margin: "0 0 28px" }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="act" value={q.do} />
      <input type="hidden" name="exp" value={q.exp} />
      <input type="hidden" name="sig" value={q.sig} />
      <button style={{ width: "100%", minHeight: 54, border: 0, borderRadius: 12, background: "#111", color: "#fff", fontSize: 17, fontWeight: 650, cursor: "pointer" }}>
        {yes ? "Approve" : "Skip"}
      </button>
    </form>,
  );
}
