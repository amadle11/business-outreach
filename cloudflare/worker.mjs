// The app on Cloudflare: Next.js through OpenNext, plus the hourly tick that Netlify's scheduled function did
// (the week's batch, the reply check and sends).
import app from "../.open-next/worker.js";

// GET /api/cron/health?page=/pipeline with the cron secret: opens one signed-in page the way a browser would and says only
// whether it loaded. The page itself is never sent back.
const PAGES = /^\/(?:|pipeline(?:\?stage=[a-z]+)?|calls|settings|batch|leads\/\d+)$/;
async function health(request, env, ctx) {
  const url = new URL(request.url), page = url.searchParams.get("page") ?? "/";
  if (!env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${env.CRON_SECRET}`) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!PAGES.test(page) || !env.ADMIN_PASSWORD) return Response.json({ error: "not a page that can be checked" }, { status: 400 });
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`outreach:${env.ADMIN_PASSWORD}`));
  const cookie = "outreach_session=" + [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const t = Date.now(), res = await app.fetch(new Request(url.origin + page, { headers: { cookie } }), env, ctx), html = await res.text();
  const digest = html.match(/"digest\\?":\\?"(\d+)/)?.[1] ?? html.match(/data-dgst="(\d+)"/)?.[1] ?? null;
  return Response.json({ page, status: res.status, ok: res.status === 200 && !digest && /<h1/.test(html), digest, ms: Date.now() - t, size: html.length });
}

export default {
  fetch: (request, env, ctx) => (new URL(request.url).pathname === "/api/cron/health" ? health(request, env, ctx) : app.fetch(request, env, ctx)),
  async scheduled(_event, env, ctx) {
    if (!env.APP_URL || !env.CRON_SECRET) return console.log("hourly-tick: APP_URL or CRON_SECRET missing");
    const url = `${env.APP_URL.replace(/\/$/, "")}/api/cron/daily?part=tick`;
    const res = await app.fetch(new Request(url, { headers: { Authorization: `Bearer ${env.CRON_SECRET}` } }), env, ctx);
    console.log("hourly-tick:", res.status, (await res.text()).slice(0, 500));
  },
};
