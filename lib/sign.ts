import crypto from "node:crypto";

// Signed links for your daily email, so Approve / Skip work with one tap without logging in.
function secret() {
  const s = process.env.CRON_SECRET || process.env.ADMIN_PASSWORD;
  if (!s) throw new Error("CRON_SECRET is not set");
  return s;
}

export function sign(payload: string) {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url").slice(0, 32);
}

/** Link that approves or skips one sample. Valid for 7 days. */
export function decisionLink(base: string, id: number, act: "approve" | "skip") {
  const exp = Math.floor(Date.now() / 1000) + 7 * 86400;
  return `${base}/r?id=${id}&do=${act}&exp=${exp}&sig=${sign(`${id}:${act}:${exp}`)}`;
}

export function checkDecision(id: number, act: string, exp: number, sig: string) {
  if (!id || !["approve", "skip"].includes(act) || !exp || exp < Date.now() / 1000) return false;
  const want = sign(`${id}:${act}:${exp}`);
  return want.length === sig.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig));
}
