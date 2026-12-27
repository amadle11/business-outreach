"use client";

import { useId, useState, useTransition } from "react";
import { reviewSample } from "@/app/(admin)/actions";
import type { Act, Decision } from "@/lib/decide";

/** Approve, Redesign or Skip one finished sample or demo. Used on the home page and the lead page. */
export default function SampleReview({ id, name, approved, canApprove }: { id: number; name: string; approved: boolean; canApprove: boolean }) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [said, setSaid] = useState<Decision | null>(null);
  const [busy, start] = useTransition();
  const box = useId();
  const go = (act: Act) =>
    start(async () => {
      const r = await reviewSample(id, act, note);
      setSaid(r);
      if (r.ok) setAsking(false);
    });

  return (
    <div className="review" role="group" aria-label={`Your call on ${name}`}>
      {asking ? (
        <form onSubmit={(e) => { e.preventDefault(); go("redesign"); }}>
          <label htmlFor={box}>What should change?</label>
          <textarea id={box} rows={3} required minLength={3} maxLength={1000} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="review-row">
            <button className="btn primary" disabled={busy || note.trim().length < 3}>{busy ? "Sending…" : "Send back"}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="review-row">
          {approved ? <span className="pill green">Approved</span> : canApprove && <button className="btn primary" disabled={busy} onClick={() => go("approve")}>Approve</button>}
          <button className="btn" disabled={busy} onClick={() => { setSaid(null); setAsking(true); }}>Redesign</button>
          <button className="btn" disabled={busy} onClick={() => go("skip")}>Skip</button>
        </div>
      )}
      {said && <p className={said.ok ? "muted small" : "small err"} role="status"><b>{said.title}.</b> {said.body}</p>}
    </div>
  );
}
