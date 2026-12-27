import { getBusiness, setStatus } from "./businesses";
import { whenItSends } from "./clock";
import { logEvent, run } from "./db";
import { checkEmail } from "./email-gate";
import { isShown } from "./ready";
import { NOTE_MAX, sendBack } from "./redesigns";

// The three answers to a sample or demo: Approve, Redesign, Skip. The home page and the lead page both go through here.
export type Act = "approve" | "redesign" | "skip";
export type Decision = { ok: boolean; title: string; body: string };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

async function open(id: number) {
  const b = await getBusiness(id);
  if (!b) return { b: null, no: { ok: false, title: "That business isn't in the app", body: "Nothing changed." } };
  if (b.status !== "approved") return { b: null, no: { ok: false, title: `${b.name} was already handled`, body: "Nothing changed." } };
  return { b, no: null };
}

export async function approveSample(id: number, from: string): Promise<Decision> {
  const { b, no } = await open(id);
  if (!b) return no;
  if (!isShown(b))
    return { ok: false, title: `${b.name} can't be sent`, body: "It hasn't passed the quality check, so it stays held back." };
  const issue = await checkEmail(b);
  if (issue) return { ok: false, title: `${b.name} can't be emailed yet`, body: `${cap(issue.reason)}. Fix it on its page in the app.` };
  if (!b.ok_to_send) {
    await run("UPDATE businesses SET ok_to_send=1, updated_at=datetime('now') WHERE id=?", [id]);
    await logEvent(id, "you_approved", `You approved the sample from ${from}`);
  }
  return { ok: true, title: `Approved: ${b.name}`, body: `It goes to ${b.email} ${whenItSends()}.` };
}

export async function skipSample(id: number, from: string): Promise<Decision> {
  const { b, no } = await open(id);
  if (!b) return no;
  await setStatus(id, "removed", `You skipped it from ${from}`);
  return { ok: true, title: `Skipped: ${b.name}`, body: "It won't be sent." };
}

export async function redesignSample(id: number, raw: string, from: string): Promise<Decision> {
  const note = raw.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
  if (note.length < 3) return { ok: false, title: "Say what to change", body: "A few words are enough. The redesign is built around your note." };
  const { b, no } = await open(id);
  if (!b) return no;
  if (b.is_sample) return { ok: false, title: "Practice businesses aren't rebuilt", body: "Nothing changed." };
  await sendBack(b, note, from);
  return { ok: true, title: `Sent back: ${b.name}`, body: "It's being redone around your note and comes back here when it's ready." };
}
