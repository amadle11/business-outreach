"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { all, logEvent, one, run } from "@/lib/db";
import { setStatus } from "@/lib/businesses";
import { loadSamples } from "@/lib/sample";
import { sendApproved } from "@/lib/send";
import { checkInbox } from "@/lib/inbox";
import { cleanEmail } from "@/lib/email-gate";
import { DEFAULTS, setSetting } from "@/lib/settings";
import { approveSample, redesignSample, skipSample, type Act, type Decision } from "@/lib/decide";
import { BUNDLES, canGoLive, SERVICES, SERVICE_STATUS, type LeadOffer } from "@/lib/offer";
import { decideReply, queueReplies } from "@/lib/reviews";
import { isTrack, TRACKS } from "@/lib/tracks";
import { STATUSES } from "@/lib/types";

function refresh() {
  revalidatePath("/", "layout");
}

/** Approve, Redesign and Skip on a finished sample: Muse taps Anthony's answer from the chat. */
export async function reviewSample(id: number, act: Act, note = ""): Promise<Decision> {
  const from = "the app";
  const r = act === "approve" ? await approveSample(id, from) : act === "redesign" ? await redesignSample(id, note, from) : await skipSample(id, from);
  refresh();
  return r;
}

export async function unreviewLeads(ids: number[]) {
  for (const id of ids) await setStatus(id, "new", "Put back with the leads");
  refresh();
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
  return `Added ${n} made up businesses under Leads. Sending to them is always pretend.`;
}

export async function clearSamples() {
  await run("DELETE FROM events WHERE business_id IN (SELECT id FROM businesses WHERE is_sample=1)");
  await run("DELETE FROM businesses WHERE is_sample=1");
  refresh();
}

export async function saveLead(formData: FormData) {
  const id = Number(formData.get("id"));
  const fields = ["email", "phone", "street", "city", "state", "zip", "notes", "deal_value"] as const;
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

export async function markHandled(id: number) {
  await run("UPDATE businesses SET needs_response=0 WHERE id=?", [id]);
  await logEvent(id, "handled", "Marked as responded");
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

/** Sends one lead from its detail page. */
export async function sendOne(id: number): Promise<string> {
  const r = await sendApproved([id]);
  refresh();
  if (r.errors.length) return `Failed: ${r.errors[0].error}`;
  if (r.skipped.length) return `Skipped: ${r.skipped[0].reason}`;
  if (r.tests) return "Practice send: the email went to you.";
  if (r.emailed) return "Emailed.";
  return "Nothing sent.";
}

/** Moves a lead to a status from its detail page. */
export async function markStatus(id: number, status: string) {
  if (!(STATUSES as readonly string[]).includes(status)) return;
  if (status === "won" || status === "lost") await run("UPDATE businesses SET needs_response=0, follow_up_at=NULL WHERE id=?", [id]);
  await setStatus(id, status);
  refresh();
}

/** Which tracks a lead fits, the one it leads with, its services, package and prices. Empty prices stay empty. */
export async function saveOffer(formData: FormData) {
  const id = Number(formData.get("id"));
  const b = await one<{ status: string; tracks: string; custom_html: string | null }>("SELECT status, tracks, CASE WHEN custom_html IS NULL THEN NULL ELSE '1' END AS custom_html FROM businesses WHERE id=?", [id]);
  if (!b) return;
  const lead = isTrack(formData.get("lead")) ? String(formData.get("lead")) : "sites";
  const tracks = [lead, ...TRACKS.map((t) => t.key).filter((k) => k !== lead && formData.get(`track_${k}`))].join(",");
  const price = (k: string) => (Number(formData.get(k)) > 0 ? Number(formData.get(k)) : null);
  const offer: LeadOffer = { services: {}, bundle: BUNDLES.some((x) => x.key === formData.get("bundle")) ? String(formData.get("bundle")) : null, once: price("once"), monthly: price("monthly") };
  for (const s of SERVICES) {
    const v = String(formData.get(`service_${s.key}`) ?? "none") as keyof typeof SERVICE_STATUS;
    if (v in SERVICE_STATUS && v !== "none" && (v !== "live" || canGoLive(s.key))) offer.services[s.key] = v;
  }
  // What it leads with changed before anything was sent: an unfinished website build stops, and an old yes no longer counts.
  const wasSite = b.tracks.startsWith("sites"), site = lead === "sites";
  const moved = !b.tracks.startsWith(lead) && ["queued", "approved"].includes(b.status);
  const status = moved && (wasSite ? b.status === "queued" : site && !b.custom_html) ? "new" : b.status;
  await run(`UPDATE businesses SET tracks=?, offer=?, status=?${moved ? ", ok_to_send=0" : ""}, updated_at=datetime('now') WHERE id=?`, [tracks, JSON.stringify(offer), status, id]);
  await logEvent(id, "edit", `Tracks and services updated (leads with ${TRACKS.find((t) => t.key === lead)!.name})`);
  refresh();
}

/** Writes replies to the reviews already saved for this business. Nothing is posted. */
export async function writeReplies(id: number): Promise<string> {
  const b = await one<{ id: number; reviews: string | null; phone: string | null }>("SELECT id, reviews, phone FROM businesses WHERE id=?", [id]);
  const n = b ? await queueReplies(b) : 0;
  refresh();
  return n ? `${n} ${n === 1 ? "reply" : "replies"} written. Nothing is posted.` : "No new reviews to answer.";
}
export async function answerReply(act: "approved" | "skipped", formData: FormData) {
  await decideReply(Number(formData.get("id")), act, String(formData.get("draft") ?? ""));
  refresh();
}
