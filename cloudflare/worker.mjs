// The app on Cloudflare: Next.js through OpenNext, plus the hourly tick that Netlify's scheduled function did
// (the morning brief once a day from 7 AM New York time, otherwise the reply check and sends).
import app from "../.open-next/worker.js";

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    if (!env.APP_URL || !env.CRON_SECRET) return console.log("hourly-tick: APP_URL or CRON_SECRET missing");
    const url = `${env.APP_URL.replace(/\/$/, "")}/api/cron/daily?part=tick`;
    const res = await app.fetch(new Request(url, { headers: { Authorization: `Bearer ${env.CRON_SECRET}` } }), env, ctx);
    console.log("hourly-tick:", res.status, (await res.text()).slice(0, 500));
  },
};
