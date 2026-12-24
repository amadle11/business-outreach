"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { all, logEvent, one, run } from "@/lib/db";
import { setStatus } from "@/lib/businesses";
import { weeklyStep } from "@/lib/weekly";
import { loadSamples } from "@/lib/sample";
import { sendApproved, type SendSummary } from "@/lib/send";
import { checkInbox } from "@/lib/inbox";
import { cleanEmail } from "@/lib/email-gate";
import { approveAll, type ApproveAllResult } from "@/lib/ready";
import { DEFAULTS, setSetting } from "@/lib/settings";
import { approveSample, redesignSample, skipSample, type Decision } from "@/lib/decide";
import type { Act } from "@/lib/sign";
import { STATUSES } from "@/lib/types";

function refresh() {
  revalidatePath("/", "layout");
}

/** Approving queues a custom homepage build; sample leads (and leads that already have one) skip straight to ready. */
export async function approveLeads(ids: number[]) {
  for (const id of ids) {
    const b = await one<{ is_sample: number; custom_html: string | null }>(
      "SELECT is_sample, custom_html FROM businesses WHERE id=?",
      [id],
    );
    if (!b) continue;
    if (b.is_sample || b.custom_html) await setStatus(id, "approved", "Approved");
    else {
      await run("UPDATE businesses SET build_error=NULL, build_attempts=0 WHERE id=?", [id]);
      await setStatus(id, "queued", "Approved, homepage queued to be built");
    }
  }
  refresh();
}

/** Throws away the built homepage and builds a fresh one. */
export async function rebuildSites(ids: number[]) {
  for (const id of ids) {
    await run("UPDATE businesses SET build_error=NULL, build_attempts=0, updated_at=datetime('now') WHERE id=?", [id]);
    await setStatus(id, "queued", "Rebuild requested");
  }
  refresh();
}

/** Approve, Redesign and Skip on a finished sample: the same three answers as in the Monday brief. */
export async function reviewSample(id: number, act: Act, note = ""): Promise<Decision> {
  const from = "the app";
  const r = act === "approve" ? await approveSample(id, from) : act === "redesign" ? await redesignSample(id, note, from) : await skipSample(id, from);
  refresh();
  return r;
}

export async function removeLeads(ids: number[]) {
  for (const id of ids) await setStatus(id, "removed", "Removed from review");
  refresh();
}

export async function unreviewLeads(ids: number[]) {
  for (const id of ids) await setStatus(id, "new", "Moved back to review");
  refresh();
}

/** Sends a few leads per call so each request stays short; the Review page calls it in a loop. */
export async function sendNow(ids: number[]): Promise<SendSummary> {
  const r = await sendApproved(ids);
  refresh();
  return r;
}

export async function updateEmail(id: number, email: string) {
  const v = cleanEmail(email);
  // You typed it, so it counts as checked.
  await run("UPDATE businesses SET email=?, email_confirmed=?, updated_at=datetime('now') WHERE id=?", [v, v ? 1 : 0, id]);
  await logEvent(id, "edit", v ? `Email set to ${v}` : "Email cleared");
  refresh();
}

/** One step of the lead search. The dashboard button calls it repeatedly until done. */
export async function findLeadsStep(fresh: boolean): Promise<{ done: boolean; total: number; phase: string; error?: string }> {
  try {
    const r = await weeklyStep(fresh);
    if (r.done) refresh();
    return { done: r.done, total: r.ready, phase: r.phase, error: r.error };
  } catch (e) {
    return { done: true, total: 0, phase: "error", error: e instanceof Error ? e.message : String(e) };
  }
}

/** Approve all: every Ready sample with a verified address. The button calls it again while there are more to send. */
export async function approveAllReady(): Promise<ApproveAllResult> {
  const r = await approveAll("the app");
  refresh();
  return r;
}

/** You checked an address the app wasn't sure about, and it's right. */
export async function confirmEmail(id: number) {
  await run("UPDATE businesses SET email_confirmed=1, updated_at=datetime('now') WHERE id=? AND email IS NOT NULL", [id]);
  await logEvent(id, "edit", "You confirmed the email address");
  refresh();
}

export async function checkInboxNow(): Promise<string> {
  try {
    const r = await checkInbox();
    refresh();
    return `Gmail checked: ${r.replies} new replies, ${r.answered} you've answered, ${r.bounces} bounces.`;
  } catch (e) {
    return `Gmail check failed: ${e instanceof Error ? e.message : e}`;
  }
}

export async function loadSampleLeads(): Promise<string> {
  const n = await loadSamples();
  refresh();
  return `Added ${n} sample leads to the review screen. Sends to sample leads are simulated.`;
}

export async function clearSamples() {
  await run("DELETE FROM events WHERE business_id IN (SELECT id FROM businesses WHERE is_sample=1)");
  await run("DELETE FROM businesses WHERE is_sample=1");
  refresh();
}

export async function saveLead(formData: FormData) {
  const id = Number(formData.get("id"));
  const fields = ["email", "phone", "street", "city", "state", "zip", "notes", "follow_up_at", "profile", "deal_value"] as const;
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  for (const f of fields) {
    if (!formData.has(f)) continue;
    const raw = String(formData.get(f) ?? "").trim();
    const v = f === "email" ? cleanEmail(raw) ?? "" : raw;
    if (f === "email") {
      const old = await one<{ email: string | null }>("SELECT email FROM businesses WHERE id=?", [id]);
      if ((old?.email ?? "") !== v) {
        sets.push("email_confirmed=?");
        args.push(v ? 1 : 0);
        // An address typed in here is Anthony's own call, so the send step trusts it. Saving other fields doesn't count.
        sets.push(`email_note=${v ? "'entered by you'" : "NULL"}`);
      }
    }
    sets.push(`${f}=?`);
    args.push(f === "deal_value" ? (v ? Number(v) : null) : v || null);
  }
  if (sets.length) {
    await run(`UPDATE businesses SET ${sets.join(",")}, updated_at=datetime('now') WHERE id=?`, [...args, id]);
    await logEvent(id, "edit", "Details updated");
  }
  const status = String(formData.get("status") || "");
  if ((STATUSES as readonly string[]).includes(status)) await setStatus(id, status);
  refresh();
}

export async function logCall(formData: FormData) {
  const id = Number(formData.get("id"));
  const outcome = String(formData.get("outcome") || "Call");
  const note = String(formData.get("note") || "").trim();
  const followUp = String(formData.get("follow_up_at") || "").trim();
  await logEvent(id, "call", `${outcome}${note ? `: ${note}` : ""}`);
  if (followUp) await run("UPDATE businesses SET follow_up_at=? WHERE id=?", [followUp, id]);
  if (outcome === "Talked, interested") await setStatus(id, "talking");
  if (outcome === "Not interested") await setStatus(id, "lost");
  if (outcome === "Sold") await setStatus(id, "won");
  await run("UPDATE businesses SET needs_response=0, updated_at=datetime('now') WHERE id=?", [id]);
  refresh();
}

/** Quick outcome buttons on the call list. */
export async function callOutcome(id: number, outcome: "no_answer" | "voicemail" | "texted" | "interested" | "not_interested" | "bad_number") {
  const plusDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
  const label = {
    no_answer: "No answer",
    voicemail: "Left voicemail",
    texted: "Talked, texted them the sample link",
    interested: "Talked, they're interested",
    not_interested: "Not interested",
    bad_number: "Wrong number / closed",
  }[outcome];
  await logEvent(id, "call", label);
  if (outcome === "no_answer" || outcome === "voicemail") {
    await run("UPDATE businesses SET follow_up_at=?, updated_at=datetime('now') WHERE id=?", [plusDays(outcome === "no_answer" ? 2 : 3), id]);
  } else if (outcome === "texted" || outcome === "interested") {
    await run(
      "UPDATE businesses SET status=?, channel='call', contacted_at=coalesce(contacted_at, datetime('now')), follow_up_at=?, updated_at=datetime('now') WHERE id=?",
      [outcome === "interested" ? "talking" : "contacted", plusDays(3), id],
    );
  } else if (outcome === "not_interested") {
    await run("UPDATE businesses SET follow_up_at=NULL WHERE id=?", [id]);
    await setStatus(id, "lost");
  } else {
    await run("UPDATE businesses SET follow_up_at=NULL WHERE id=?", [id]);
    await setStatus(id, "removed", "Wrong number or closed");
  }
  refresh();
}

export async function markHandled(id: number) {
  await run("UPDATE businesses SET needs_response=0 WHERE id=?", [id]);
  await logEvent(id, "handled", "Marked as responded");
  refresh();
}

export async function clearFollowUp(id: number) {
  await run("UPDATE businesses SET follow_up_at=NULL WHERE id=?", [id]);
  await logEvent(id, "handled", "Follow-up reminder cleared");
  refresh();
}

export async function saveSettings(formData: FormData) {
  for (const key of Object.keys(DEFAULTS)) {
    if (formData.has(key)) await setSetting(key, String(formData.get(key) ?? ""));
  }
  // Checkboxes: present only when checked. A hidden "_checkboxes" lists the ones on this form.
  for (const key of String(formData.get("_checkboxes") || "").split(",").filter(Boolean)) {
    await setSetting(key, formData.get(key) ? "1" : "0");
  }
  refresh();
  redirect(`/settings?saved=${formData.get("_section") || 1}`);
}

export async function resetTemplate(keys: string[]) {
  for (const k of keys) if (k in DEFAULTS) await setSetting(k, DEFAULTS[k]);
  refresh();
}

export async function leadIdsByStatus(status: string) {
  return (await all<{ id: number }>("SELECT id FROM businesses WHERE status=?", [status])).map((r) => r.id);
}

/** Sends one lead from its detail page. */
export async function sendOne(id: number): Promise<string> {
  const r = await sendApproved([id]);
  refresh();
  if (r.errors.length) return `Failed: ${r.errors[0].error}`;
  if (r.skipped.length) return `Skipped: ${r.skipped[0].reason}`;
  if (r.tests) return "Practice send: the email went to you.";
  if (r.emailed) return "Emailed.";
  if (r.calls) return "Added to your call list.";
  if (r.postcards) return "Postcard sent.";
  return "Nothing sent.";
}

/** Moves a lead to a status from its detail page. */
export async function markStatus(id: number, status: string) {
  if (!(STATUSES as readonly string[]).includes(status)) return;
  if (status === "won" || status === "lost") await run("UPDATE businesses SET needs_response=0, follow_up_at=NULL WHERE id=?", [id]);
  await setStatus(id, status);
  refresh();
}
