import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { failBuild, pendingJobs, report, requeueHeld, saveBuild, saveQa, saveRevision, saveShot } from "@/lib/worker-jobs";

export const dynamic = "force-dynamic";

/** GET: what the worker should do next. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const u = new URL(req.url);
  if (u.searchParams.get("report") === "1") return NextResponse.json(await report());
  const only = u.searchParams.get("only");
  return NextResponse.json(await pendingJobs(only ? Number(only) : null, Number(u.searchParams.get("limit") || 6)));
}

/** POST: a finished screenshot, build, failed build, correction or quality check. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json()) as
    | { type: "shot"; id: number; kind: string; data: string }
    | { type: "built"; id: number; html: string; notes: string }
    | { type: "failed"; id: number; attempts: number; error: string }
    | { type: "revised"; id: number; html: string; notes: string }
    | { type: "requeue_held" }
    | { type: "qa"; id: number; pass: boolean; notes: string };
  if (body.type === "requeue_held") return NextResponse.json({ queued: await requeueHeld() });
  if (body.type === "shot") await saveShot(body.id, body.kind, body.data);
  else if (body.type === "built") await saveBuild(body.id, body.html, body.notes);
  else if (body.type === "failed") await failBuild(body.id, body.attempts, body.error);
  else if (body.type === "revised") await saveRevision(body.id, body.html, body.notes);
  else if (body.type === "qa") await saveQa(body.id, body.pass, body.notes);
  else return NextResponse.json({ error: "bad type" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
