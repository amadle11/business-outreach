import { scrub } from "./lib/scrub";

/**
 * Keeps the last 20 page crashes where the team can read them (the "health" job prints them), because the error screen
 * only shows a number. Contact details and links are taken out before anything is saved.
 */
export async function onRequestError(err: unknown, req: { path: string; method: string }, ctx: { routePath: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const e = err as Error & { digest?: string; cause?: unknown };
  const row = {
    at: new Date().toISOString().slice(0, 19) + "Z",
    digest: e?.digest ?? null,
    page: ctx.routePath,
    method: req.method,
    error: scrub(`${e?.name ?? "Error"}: ${e?.message ?? err}${e?.cause ? ` (cause: ${(e.cause as Error)?.message ?? e.cause})` : ""}`).slice(0, 400),
    where: scrub((e?.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim()).join(" | ")).slice(0, 600),
  };
  console.error("page crash", JSON.stringify(row));
  try {
    const { one, run } = await import("./lib/db");
    const old = await one<{ value: string }>("SELECT value FROM settings WHERE key='error_log'");
    let list: unknown[] = [];
    try { list = JSON.parse(old?.value ?? "[]"); } catch {}
    await run("INSERT INTO settings (key, value) VALUES ('error_log', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [JSON.stringify([row, ...list].slice(0, 20))]);
  } catch (x) {
    console.error("page crash not saved", (x as Error)?.message);
  }
}
