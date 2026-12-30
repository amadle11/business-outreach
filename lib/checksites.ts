import { all, logEvent, one, run } from "./db";
import { auditSite, domainExists } from "./audit";
import { emailTakenBy } from "./businesses";
import { isExcluded } from "./exclude";
import { opsTracks } from "./tracks";
import { getSettings } from "./settings";
import type { Business } from "./types";

/**
 * Checks a few businesses' websites (status "checking"). Outdated ones become leads;
 * ones that look fine are set aside as "modern_site". Call repeatedly while it returns more: true.
 */
const FILLER = /\b(the|and|of|llc|inc|co|restaurant|bar|grill|cafe|café|bistro|pizzeria|pizza|deli|bakery|shop|barbershop|barber|salon|market|store|services?|company|nj)\b/g;

/** Guess the domains a small business would use, e.g. "Micchelli's Pizza" -> micchellispizza.com. */
export function guessDomains(name: string, city: string | null) {
  const base = name.toLowerCase().replace(/&/g, "and").replace(/['’]/g, "").replace(/\(.*?\)/g, "");
  const full = base.replace(/[^a-z0-9]/g, "");
  const core = base.replace(FILLER, " ").replace(/[^a-z0-9]/g, "");
  const town = (city || "").toLowerCase().replace(/[^a-z]/g, "");
  const stems = [...new Set([full, core, core && town ? core + town : "", full && town ? full + town : "", core ? core + "nj" : ""])].filter(
    (x) => x.length >= 4,
  );
  return stems.flatMap((d) => [`${d}.com`, `${d}.net`]).slice(0, 8);
}

/** Look for a website the business has but didn't put on Google. Returns the domain or null. */
async function findUnlistedSite(b: Business): Promise<string | null> {
  const nameWord = b.name.toLowerCase().replace(/['’]/g, "").replace(FILLER, " ").match(/[a-z]{4,}/)?.[0];
  const results = await Promise.all(
    guessDomains(b.name, b.city).map(async (d) => ({ d, r: await domainExists(`https://${d}/`) })),
  );
  for (const { d, r } of results) {
    if (!r.exists) continue;
    const html = r.page?.html?.toLowerCase() || "";
    if (/domain (is )?for sale|this domain is parked|buy this domain|hugedomains|dan\.com|sedo/.test(html)) continue;
    // A page that mentions them is theirs; a page we couldn't read is treated as theirs to be safe.
    if (!html || !nameWord || html.includes(nameWord)) return d;
  }
  return null;
}

export async function checkPendingSites(limit = 4): Promise<{ checked: number; outdated: number; more: boolean }> {
  const s = await getSettings();
  const min = Number(s.min_outdated_score) || 35;
  const rows = await all<Business>("SELECT * FROM businesses WHERE status='checking' ORDER BY id LIMIT ?", [limit]);
  // "No website" leads: make sure they really don't have one before pitching.
  const noSite = rows.filter((r) => r.lead_type === "no_site");
  const foundSites = await Promise.all(noSite.map((b) => findUnlistedSite(b).catch(() => null)));
  for (const [i, b] of noSite.entries()) {
    const found = foundSites[i];
    if (found) {
      await run(
        "UPDATE businesses SET status='modern_site', listed_website=?, site_call=NULL, site_checked_at=datetime('now'), updated_at=datetime('now') WHERE id=?",
        [`https://${found}`, b.id],
      );
    } else {
      await run("UPDATE businesses SET status='new', site_call='bad', site_checked_at=datetime('now'), updated_at=datetime('now') WHERE id=?", [b.id]);
      await logEvent(b.id, "found", `No website on Google or at the usual addresses. Found via "${b.search_query}"`);
    }
  }
  const siteRows = rows.filter((r) => r.lead_type !== "no_site");
  const audits = await Promise.all(siteRows.map((b) => auditSite(b.listed_website!, b.name).catch(() => null)));
  let outdated = 0;
  for (const [i, b] of siteRows.entries()) {
    const a = audits[i];
    const score = a ? a.score : 0;
    // Must have a clear, major problem (not just small stuff adding up) and clear the score bar.
    // The same address on two businesses belongs to neither for sure: leave it for a person to confirm.
    const email = a?.emails[0] && !(await emailTakenBy(a.emails[0], b.id)) ? a.emails[0] : null;
    // Systems and Automations leads don't need a bad website, just office work and an address to write to.
    // A website lead whose site turns out fine becomes one of those, as long as we can email them (Anthony, Dec 27 2026).
    const outdatedSite = !!a && !a.skipped && a.major && score >= min;
    // Good site or bad site, for the two tracks. A site that couldn't be opened keeps the call it had, if any.
    const call = a && !a.skipped ? (outdatedSite ? "bad" : "good") : null;
    const fine = b.lead_type !== "has_site" && !outdatedSite && !!a && !a.skipped && !!(b.email || email);
    const ops = b.lead_type === "has_site" || fine;
    const keep = !isExcluded(b) && (ops || outdatedSite);
    if (fine && keep) await run("UPDATE businesses SET lead_type='has_site', tracks=? WHERE id=?", [opsTracks(`${b.category ?? ""} ${b.search_query ?? ""}`), b.id]);
    await run(
      `UPDATE businesses SET status=?, site_score=?, site_issues=?, site_call=coalesce(?, site_call), site_checked_at=datetime('now'),
         email=coalesce(email, ?), updated_at=datetime('now') WHERE id=?`,
      [keep ? "new" : "modern_site", score, JSON.stringify(a?.issues ?? []), call, email, b.id],
    );
    if (keep) {
      outdated++;
      await logEvent(
        b.id,
        "found",
        `${ops ? "Found" : `Outdated website (score ${score}/100) found`} via "${b.search_query}"${email ? `. Email found: ${email}` : ""}`,
        a,
      );
    }
  }
  const left = await one<{ n: number }>("SELECT count(*) AS n FROM businesses WHERE status='checking'");
  return { checked: rows.length, outdated, more: (left?.n ?? 0) > 0 };
}
