import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATABASE_URL = `file:${fs.mkdtempSync(path.join(os.tmpdir(), "lanes-"))}/t.db`;
process.env.GOOGLE_PLACES_API_KEY = "x";

test("two of three searches look for Systems and Automations leads, with a website and never a venue", async () => {
  const { all, run } = await import("../lib/db");
  const { findLeadsChunk } = await import("../lib/places");
  await run("INSERT INTO settings (key,value) VALUES ('lead_types','both')");
  const real = globalThis.fetch, asked: string[] = [];
  globalThis.fetch = (async (_u: string, o: RequestInit) => {
    const q = JSON.parse(String(o.body)).textQuery as string, n = asked.push(q);
    const p = (id: string, name: string, site?: string) => ({ id: `${id}${n}`, displayName: { text: name }, formattedAddress: "1 St", websiteUri: site });
    return Response.json({ places: [p("a", `Shop ${n}`, `https://shop${n}.example`), p("b", `No Site ${n}`), p("c", "Garden State Arena", "https://arena.example")] });
  }) as typeof fetch;
  try {
    await findLeadsChunk({ fresh: true, maxSearches: 1 });
    for (let i = 0; i < 5; i++) await findLeadsChunk({ maxSearches: 1 });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(new Set(asked).size, 6);
  const rows = await all<{ search_query: string; tracks: string; lead_type: string; name: string }>("SELECT * FROM businesses ORDER BY id");
  const ops = rows.filter((r) => r.lead_type === "has_site");
  assert.equal(new Set(ops.map((r) => r.search_query)).size, 4);
  assert.ok(ops.every((r) => r.tracks !== "sites" && !/No Site|Arena/.test(r.name)));
  assert.equal(new Set(rows.filter((r) => r.tracks === "sites").map((r) => r.search_query)).size, 2);
});
