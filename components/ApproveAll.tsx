"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { approveAllReady, confirmEmail } from "@/app/(admin)/actions";
import { Icon, ICONS } from "./icons";
import SampleReview from "./SampleReview";

export type GoItem = { id: number; name: string; email: string; slug: string; score: number; approved: boolean };
export type OutItem = { id: number; name: string; email: string | null; reason: string; canConfirm: boolean };

/** Approves and sends every Ready sample that passed the quality check and has a verified email. Used on Today and in the Pipeline. */
export default function ApproveAll({ go, out, live, open, when }: { go: GoItem[]; out: OutItem[]; live: boolean; open: boolean; when: string }) {
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [step, setStep] = useState("");
  const [busy, start] = useTransition();
  const n = go.length;

  const run = () =>
    start(async () => {
      let emailed = 0;
      let tests = 0;
      const errors: string[] = [];
      let approved = 0;
      for (let i = 0; i < 30; i++) {
        setStep(emailed ? `Sent ${emailed}…` : "Sending…");
        const r = await approveAllReady();
        approved = Math.max(approved, r.approved.length);
        emailed += r.sent?.emailed ?? 0;
        tests += r.sent?.tests ?? 0;
        errors.push(...(r.sent?.errors ?? []).map((e) => `${e.name}: ${e.error}`));
        if (!r.more || errors.length) break;
      }
      const waiting = Math.max(0, approved - emailed - tests - errors.length);
      setDone(
        [
          emailed && `${emailed} emailed.`,
          tests && `${tests} sent to you as practice emails.`,
          waiting > 0 && !emailed && `${waiting} approved. They go out ${when}.`,
          errors.length && `Didn't send: ${errors.join("; ")}`,
        ].filter(Boolean).join(" ") || "Nothing was waiting.",
      );
      setAsking(false);
      setStep("");
    });

  if (!n && !out.length && !done) return null;
  return (
    <section className="card approveall" aria-label="Ready samples">
      <div className="aa-top">
        <div className="aa-tx">
          <b>{done ? "Done" : n ? `${n} ${n === 1 ? "sample is" : "samples are"} ready to review` : "No sample can be sent yet"}</b>
          <span className="muted small" role="status">
            {done ?? (n ? `Passed the quality check, address verified. ${live ? (open ? "Emails go out right away." : `Emails go out ${when}.`) : "Practice mode: emails come to you."}` : "See the reasons below.")}
          </span>
        </div>
        {n > 0 && !done && !asking && (
          <button className="btn accent big" onClick={() => setAsking(true)}><Icon d={ICONS.send} size={16} /> Approve all {n}</button>
        )}
      </div>
      {asking && (
        <div className="aa-ask">
          <ul className="aa-list">
            {go.map((g) => (
              <li key={g.id}>
                <a href={`/p/${g.slug}`} target="_blank" rel="noreferrer"><b>{g.name}</b></a>
                <span className="muted small">{g.email} · {g.score}/10{g.approved ? " · approved" : ""}</span>
              </li>
            ))}
          </ul>
          <div className="row gap wrap">
            <button className="btn accent big" disabled={busy} onClick={run}>{busy ? step : live ? (open ? `Yes, approve and send ${n}` : `Yes, approve ${n}`) : `Yes, send ${n} (practice)`}</button>
            <button className="btn" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      )}
      {n > 0 && !done && !asking && (
        <details className="aa-out">
          <summary>Go through them one by one</summary>
          <ul className="aa-list">
            {go.map((g) => (
              <li key={g.id}>
                <a href={`/p/${g.slug}`} target="_blank" rel="noreferrer"><b>{g.name}</b></a>
                <span className="muted small">{g.score}/10</span>
                <SampleReview id={g.id} name={g.name} approved={g.approved} canApprove />
              </li>
            ))}
          </ul>
        </details>
      )}
      {out.length > 0 && (
        <details className="aa-out" open={!n || undefined}>
          <summary>Not included: {out.length}, with the reason</summary>
          <ul className="aa-list">
            {out.map((o) => (
              <li key={o.id}>
                <Link href={`/leads/${o.id}`}><b>{o.name}</b></Link>
                <span className="muted small">{o.reason}{o.email ? ` (${o.email})` : ""}</span>
                {o.canConfirm && <button className="btn small" disabled={busy} onClick={() => start(() => confirmEmail(o.id))}>The address is right</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
