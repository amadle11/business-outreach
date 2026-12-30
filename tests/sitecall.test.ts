import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATABASE_URL = `file:${fs.mkdtempSync(path.join(os.tmpdir(), "call-"))}/t.db`;
const GOOD = `<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><p>${"We print signs for local shops. ".repeat(40)}</p><a href="tel:9735550100">Call</a><a href="mailto:hello@good.example">Mail</a></body></html>`;
const BAD = `<html><body><p>${"Old shop page. ".repeat(40)}</p><marquee>Hi</marquee><a href="mailto:hello@bad.example">Mail</a></body></html>`;

const calls = async () => {
  const { all } = await import("../lib/db");
  return Object.fromEntries((await all<{ name: string; site_call: string | null }>("SELECT name, site_call FROM businesses")).map((r) => [r.name, r.site_call]));
};

test("the website check records good, bad or nothing, whatever the lead was found for", async () => {
  const { run } = await import("../lib/db");
  const { insertBusiness } = await import("../lib/businesses");
  const { checkPendingSites } = await import("../lib/checksites");
  const add = (name: string, lead_type: "outdated" | "has_site" | "no_site", site: string | null) =>
    insertBusiness({ name, profile: "home", lead_type, tracks: lead_type === "has_site" ? "systems" : "sites", listed_website: site, email: `x@${name.toLowerCase().replace(/ /g, "")}.example`, status: "checking" });
  await add("Good Outdated Lane", "outdated", "https://good.example");
  await add("Bad Outdated Lane", "outdated", "https://bad.example");
  await add("Good Office", "has_site", "https://good.example");
  await add("Bad Office", "has_site", "https://bad.example");
  await add("Blocked Office", "has_site", "https://blocked.example");
  const kept = await add("Blocked Again", "has_site", "https://blocked.example");
  await run("UPDATE businesses SET site_call='good' WHERE id=?", [kept]);
  await add("Zzyx Nowhere", "no_site", null);
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL) => {
    const h = new URL(String(u)).host;
    if (h.endsWith("good.example")) return new Response(GOOD, { headers: { "content-type": "text/html" } });
    if (h.endsWith("bad.example")) return new Response(BAD, { headers: { "content-type": "text/html" } });
    if (h.endsWith("blocked.example")) return new Response("no", { status: 403 });
    throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
  }) as typeof fetch;
  try {
    await checkPendingSites(10);
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(await calls(), {
    "Good Outdated Lane": "good", "Bad Outdated Lane": "bad", "Good Office": "good", "Bad Office": "bad",
    "Blocked Office": null, "Blocked Again": "good", "Zzyx Nowhere": "bad",
  });
  const { homeNumbers } = await import("../lib/home");
  const { getSettings } = await import("../lib/settings");
  assert.deepEqual((await homeNumbers(await getSettings())).tracks, { bad: 3, good: 3, unknown: 1 });
});

test("leads checked before today get the call that check made, and none is guessed", async () => {
  const { run } = await import("../lib/db");
  await run("DELETE FROM businesses"); await run("DELETE FROM events");
  const add = async (name: string, o: { type: string; score?: number | null; checked?: boolean; status?: string; meta?: unknown; when?: string }) => {
    const r = await run("INSERT INTO businesses (name, slug, token, lead_type, site_score, site_checked_at, status) VALUES (?,?,?,?,?,?,?)", [name, name, name, o.type, o.score ?? null, o.checked === false ? null : "2026-12-20 10:00:00", o.status ?? "new"]);
    if ("meta" in o) await run("INSERT INTO events (business_id, type, meta, created_at) VALUES (?, 'found', ?, ?)", [Number(r.lastInsertRowid), JSON.stringify(o.meta), o.when ?? "2026-12-20 10:00:01"]);
  };
  await add("outdated", { type: "outdated", score: 60 });
  await add("none", { type: "no_site" });
  await add("small issues", { type: "has_site", score: 15 });
  await add("clean, on record", { type: "has_site", score: 0, meta: { score: 0, major: false, skipped: null } });
  await add("bad office, on record", { type: "has_site", score: 70, meta: { score: 70, major: true, skipped: null } });
  await add("blocked, on record", { type: "has_site", score: 0, meta: { score: 0, major: false, skipped: "site answered 403" } });
  await add("failed check", { type: "has_site", score: 0, meta: null });
  await add("score 0, no record", { type: "has_site", score: 0 });
  await add("high score, no record", { type: "has_site", score: 50 });
  await add("older record", { type: "has_site", score: 0, meta: { score: 70, major: true, skipped: null }, when: "2026-12-01 10:00:00" });
  await add("never checked", { type: "outdated", checked: false });
  await add("set aside", { type: "outdated", score: 10, status: "modern_site" });
  const line = fs.readFileSync("lib/db.ts", "utf8").match(/`(UPDATE businesses SET site_call=CASE[^`]+)`/)![1];
  await run(line);
  assert.deepEqual(await calls(), {
    outdated: "bad", none: "bad", "small issues": "good", "clean, on record": "good", "bad office, on record": "bad",
    "blocked, on record": null, "failed check": null, "score 0, no record": null, "high score, no record": null,
    "older record": null, "never checked": null, "set aside": null,
  });
});

test("an update to the database runs only its new lines, so nobody set aside comes back", async () => {
  const { run, all } = await import("../lib/db");
  await run("DELETE FROM businesses");
  await run("INSERT INTO businesses (name, slug, token, status, email, listed_website) VALUES ('Set Aside','sa','sa','modern_site','x@sa.example','https://sa.example')");
  // The app as it ran before: every line but the newest four, and none of what those add.
  const v = Number(((await all<{ value: string }>("SELECT value FROM settings WHERE key='schema_version'"))[0].value).slice(1));
  await run("UPDATE settings SET value=? WHERE key='schema_version'", [`s${v - 4}`]);
  await run("DROP TABLE sends"); await run("ALTER TABLE businesses DROP COLUMN site_call");
  const { migrate, getClient } = await import("../lib/db");
  await migrate(getClient());
  assert.deepEqual((await all<{ status: string; site_call: string | null }>("SELECT status, site_call FROM businesses"))[0], { status: "modern_site", site_call: null });
  assert.equal((await all("SELECT * FROM sends")).length, 0);
  assert.equal((await all<{ value: string }>("SELECT value FROM settings WHERE key='schema_version'"))[0].value, `s${v}`);
});
