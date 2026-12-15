// Netlify runs this on time every hour (GitHub's scheduler often runs hours late or skips runs,
// which is why the morning brief went missing). It calls the app's own cron URL:
// the morning brief once a day from 7 AM New York time, otherwise the reply check and sends.
// Needs CRON_SECRET (already set for the app). URL is provided by Netlify.
export default async () => {
  const base = process.env.URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) {
    console.log("hourly-tick: URL or CRON_SECRET missing");
    return;
  }
  try {
    const res = await fetch(`${base}/api/cron/daily?part=tick`, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(28_000),
    });
    console.log("hourly-tick:", res.status, (await res.text()).slice(0, 500));
  } catch (e) {
    console.log("hourly-tick failed:", String(e));
  }
};

// Every hour at :07 UTC (7:07 AM, 8:07 AM ... New York time).
export const config = { schedule: "7 * * * *" };
