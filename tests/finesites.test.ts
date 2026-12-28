import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fine-")), "t.db");
process.env.DATABASE_URL = `file:${FILE}`;

test("a fine website with an email becomes a Systems and Automations lead, including the ones set aside before", async () => {
  const { all, run } = await import("../lib/db");
  const { createClient } = await import("@libsql/client");
  const add = (id: number, category: string, status: string, email: string | null) =>
    run("INSERT INTO businesses (id,name,slug,token,category,status,email,listed_website,lead_type) VALUES (?,?,?,?,?,?,?,?,'outdated')", [id, `Shop ${id}`, `s${id}`, `t${id}`, category, status, email, "https://x.example"]);
  await add(1, "Printer", "modern_site", "a@shop1.example");
  await add(2, "Accountant", "modern_site", "a@shop2.example");
  await add(3, "Printer", "modern_site", null);
  await add(4, "Printer", "opted_out", "a@shop4.example");
  // Read the upgrade line from the source and run it, the way the live database will.
  const line = fs.readFileSync("lib/db.ts", "utf8").match(/`(UPDATE businesses SET status='new', lead_type='has_site'[^`]+)`/)![1];
  await createClient({ url: `file:${FILE}` }).execute(line);
  const rows = await all<{ status: string; tracks: string }>("SELECT status, tracks FROM businesses ORDER BY id");
  assert.deepEqual(rows.map((r) => `${r.status} ${r.tracks}`), ["new systems,automations", "new automations,systems", "modern_site sites", "opted_out sites"]);

  await add(5, "Printer", "checking", null);
  await add(6, "Printer", "checking", null);
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response(`<!doctype html><html lang="en"><head><title>Shop</title><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="A printing shop in Nutley with same day service"></head><body><h1>Shop</h1><p>${"We print signs, menus and cards for local shops. ".repeat(40)}</p><a href="tel:9735550100">Call</a><a href="mailto:hello@x.example">hello@x.example</a><footer>Copyright 2026</footer></body></html>`, { headers: { "content-type": "text/html" } })) as typeof fetch;
  try {
    const { checkPendingSites } = await import("../lib/checksites");
    await checkPendingSites(1);
  } finally {
    globalThis.fetch = real;
  }
  const five = (await all<{ status: string; tracks: string; lead_type: string; email: string }>("SELECT * FROM businesses WHERE id=5"))[0];
  assert.deepEqual([five.status, five.lead_type, five.tracks, five.email], ["new", "has_site", "systems,automations", "hello@x.example"]);
});

test("excluded businesses are left out by name and by kind, and nothing goes to them", async () => {
  const { isExcluded } = await import("../lib/exclude");
  const { isSuppressed } = await import("../lib/businesses");
  assert.ok(isExcluded({ name: "Garden State Basketball Academy" }));
  assert.ok(isExcluded({ name: "Hudson Sports Data LLC" }));
  assert.ok(!isExcluded({ name: "Nutley Fitness", category: "Gym" }));
  assert.ok(!isExcluded({ name: "Signature Nails" }));
  assert.ok(await isSuppressed({ name: "Shore Basketball Camp", email: "a@b.example", place_id: null } as never));
  // Names stay fingerprints in this public repository.
  const src = fs.readFileSync("lib/exclude.ts", "utf8");
  assert.match(src, /new Set\(\["[0-9a-f]{16}"/);
});
