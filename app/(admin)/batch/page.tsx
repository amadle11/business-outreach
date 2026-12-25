import { readySplit } from "@/lib/ready";
import { whenItSends } from "@/lib/clock";
import { previewUrl } from "@/lib/template";
import { weekBatch } from "@/lib/batch";
import { all } from "@/lib/db";
import { PageHead } from "@/components/Nav";
import SampleReview from "@/components/SampleReview";

// The Monday batch: Muse copies the list to Anthony in chat, he answers approve, redesign or skip for each one, and
// Muse records his answers here (Anthony, Dec 25 2026). Only samples that passed the check and still need an answer.
export default async function Batch() {
  const { go } = await readySplit();
  const waiting = go.filter((b) => !b.ok_to_send);
  const w = await weekBatch();
  const redone = new Map(
    (await all<{ business_id: number; note: string; changed: string | null }>("SELECT business_id, note, changed FROM redesigns WHERE done_at IS NOT NULL ORDER BY id")).map((r) => [Number(r.business_id), r]),
  );
  const text = waiting
    .map((b, i) => {
      const r = redone.get(b.id);
      return `${i + 1}. ${b.name}${b.city ? `, ${b.city}` : ""}\n${previewUrl(b)}${r ? `\nYou asked: ${r.note}\nWhat changed: ${r.changed}` : ""}`;
    })
    .join("\n\n");
  return (
    <div className="stack">
      <PageHead
        title="Monday batch"
        sub={waiting.length ? `${waiting.length} ${waiting.length === 1 ? "sample needs" : "samples need"} an answer. Approved ones go out ${whenItSends()}.` : "No samples need an answer."}
      />
      {w.working > 0 && <p className="muted">{w.working} more {w.working === 1 ? "is" : "are"} still being built or checked.</p>}
      {waiting.length > 0 && (
        <>
          <div className="card">
            <h3>To share with Anthony</h3>
            <pre data-batch style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", font: "inherit", margin: 0, userSelect: "all" }}>{`${text}\n\nReply approve, redesign (and what to change) or skip for each one.`}</pre>
          </div>
          <div className="card aa-out">
            <h3>His answers</h3>
            <ul className="aa-list">
              {waiting.map((b) => (
                <li key={b.id}>
                  <a href={previewUrl(b)} target="_blank" rel="noreferrer"><b>{b.name}</b></a>
                  <span className="muted small">{b.qa_score}/10</span>
                  <SampleReview id={b.id} name={b.name} approved={false} canApprove />
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
