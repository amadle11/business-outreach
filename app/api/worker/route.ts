import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { before, currentRules, demoReady, failBuild, pendingJobs, queueBuilds, report, requeueHeld, resetSamples, samplePrints, saveBuild, saveEmail, saveQa, saveRevision, saveShot, WORKER_API } from "@/lib/worker-jobs";

import type { Print } from "@/lib/uniqueness";

export const dynamic = "force-dynamic";

/** GET: what the worker should do next. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const u = new URL(req.url);
  if (u.searchParams.get("report") === "1")
    return NextResponse.json(await report((u.searchParams.get("names") || "").split("|").map((s) => s.trim()).filter(Boolean).slice(0, 20)));
  if (u.searchParams.get("prints") === "1") return NextResponse.json({ api: WORKER_API, samples: await samplePrints(), rules: await currentRules() });
  if (u.searchParams.get("before")) return NextResponse.json(await before(Number(u.searchParams.get("before"))));
  const only = u.searchParams.get("only");
  return NextResponse.json(await pendingJobs(only ? Number(only) : null, Number(u.searchParams.get("limit") || 6)));
}

/** POST: a finished screenshot, build, failed build, correction or quality check. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json()) as
    | { type: "shot"; id: number; kind: string; data: string }
    | { type: "built"; id: number; html: string; notes: string; brief?: string; seed?: boolean }
    | { type: "failed"; id: number; attempts: number; error: string }
    | { type: "revised"; id: number; html: string; notes: string }
    | { type: "requeue_held" }
    | { type: "reset_samples"; confirm: "delete every sample" }
    | { type: "queue"; ids: number[] }
    | { type: "demo_ready"; id: number; changed: string }
    | { type: "qa"; id: number; pass: boolean; notes: string; score?: number | null; print?: Print | null; changed?: string | null }
    | { type: "email"; id: number; email: string | null; note: string };
  if (body.type === "requeue_held") return NextResponse.json({ queued: await requeueHeld() });
  if (body.type === "queue") return NextResponse.json({ queued: await queueBuilds(body.ids) });
  if (body.type === "demo_ready") return NextResponse.json({ ok: await demoReady(body.id, body.changed) });
  if (body.type === "reset_samples") {
    if (body.confirm !== "delete every sample") return NextResponse.json({ error: "not confirmed" }, { status: 400 });
    return NextResponse.json(await resetSamples());
  }
  if (body.type === "shot") await saveShot(body.id, body.kind, body.data);
  else if (body.type === "built") {
    if (!(await saveBuild(body.id, body.html, body.notes, body.brief ?? null, !!body.seed))) return NextResponse.json({ ok: false, reason: "lead isn't waiting for a sample" });
  }
  else if (body.type === "failed") await failBuild(body.id, body.attempts, body.error);
  else if (body.type === "revised") await saveRevision(body.id, body.html, body.notes);
  else if (body.type === "qa") await saveQa(body.id, body.pass, body.notes, body.score ?? null, body.print ?? null, body.changed ?? null);
  else if (body.type === "email") await saveEmail(body.id, body.email, body.note);
  else return NextResponse.json({ error: "bad type" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
