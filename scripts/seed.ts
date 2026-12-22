/**
 * Samples designed by hand, kept in content/samples/<name>/ (index.html and brief.json, photos in public/samples/<name>/).
 *
 *   npx tsx scripts/seed.ts check     Runs the full quality check on the files as they are, before anything goes live.
 *                                     Writes screenshots and results.json to OUT_DIR. HARD_ONLY=1 skips the scored review.
 *   npx tsx scripts/seed.ts publish   Puts them on their leads. The worker then checks them again where they really live.
 *
 * Env: CHROME_PATH, ANTHROPIC_API_KEY (check), APP_URL and CRON_SECRET (publish), ONLY (folder names, comma separated).
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import puppeteer from "puppeteer-core";
import { hardCheck, judge, kindOfReference, openReference, type Reference } from "../lib/judge";
import type { Business } from "../lib/types";
import { compare, type Other } from "../lib/uniqueness";

type Seed = { dir: string; id: number; name: string; category: string; city: string; phone: string; brief: string; notes: string; html: string };
const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "content/samples");
const OUT = process.env.OUT_DIR || "/tmp/samples";
const MODEL = "claude-opus-5-5";
const only = (process.env.ONLY || "").split(",").filter(Boolean);

const seeds: Seed[] = fs
  .readdirSync(DIR)
  .filter((d) => fs.existsSync(path.join(DIR, d, "brief.json")))
  .map((dir) => ({ dir, ...JSON.parse(fs.readFileSync(path.join(DIR, dir, "brief.json"), "utf8")), html: fs.readFileSync(path.join(DIR, dir, "index.html"), "utf8") }));

const TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };

async function check() {
  fs.mkdirSync(OUT, { recursive: true });
  const pub = path.join(ROOT, "public");
  const server = http.createServer((q, r) => {
    const f = path.join(pub, path.normalize(decodeURIComponent(q.url!.split("?")[0])));
    if (!f.startsWith(pub) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return void r.writeHead(404).end();
    r.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream", "access-control-allow-origin": "*" }).end(fs.readFileSync(f));
  });
  await new Promise<void>((r) => server.listen(0, r));
  const origin = `http://localhost:${(server.address() as { port: number }).port}`;
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const hardOnly = !!process.env.HARD_ONLY;
  const client = hardOnly ? null : new Anthropic();
  const refs = new Map<string, Reference>();
  const results: { name: string; brief: string; pass: boolean; score: number | null; notes: string; differs: { from: string; layout: number; order: number; color: number; problems: string[] }[] }[] = [];
  const prints: Other[] = [];
  try {
    // Everyone's print first, so each sample is compared with all the others and not only the ones before it.
    const first = [];
    for (const s of seeds) {
      const h = await hardCheck(browser, s.html, s as unknown as Business, [], origin);
      first.push(h);
      if (h.print) prints.push({ id: s.id, name: s.name, print: h.print });
    }
    for (const [i, s] of seeds.entries()) {
      if (only.length && !only.includes(s.dir)) continue;
      const b = s as unknown as Business;
      const kind = kindOfReference(b);
      if (client && !refs.has(kind)) refs.set(kind, await openReference(browser, kind));
      const others = prints.filter((p) => p.id !== s.id);
      const v = client
        ? await judge(browser, client, MODEL, s.html, b, s.brief, others, refs.get(kind)!, origin)
        : await hardCheck(browser, s.html, b, others, origin).then((h) => ({ ...h, pass: !h.hard.length, score: null, notes: h.hard.join("; ") || `hard rules passed (${h.closest})` }));
      const differs = v.print ? others.map((o) => compare(v.print!, o)).map((c) => ({ from: c.name, layout: c.layout, order: c.order, color: Math.round(c.color), problems: c.problems })) : [];
      results.push({ name: s.name, brief: s.brief, pass: v.pass, score: v.score, notes: v.notes, differs });
      console.log(`${v.pass ? "✓" : "✕"} ${s.name}: ${v.notes}`);
      for (const d of differs) console.log(`    vs ${d.from}: layout ${Math.round(d.layout * 100)}% alike, order ${Math.round(d.order * 100)}% alike, color distance ${d.color}`);
      const p = v.print ?? first[i].print;
      if (p) console.log(`    ${p.display} / ${p.body}, accent ${p.accent}, grounds ${p.grounds.map((g) => g.hex).join(" ")}, hero ${p.hero.media}/${p.hero.align}, ${p.blocks.map((k) => k.kind).join(" > ")}`);
      for (const [k, c] of [["desktop", v.desktop], ["phone", v.phone]] as const) {
        fs.writeFileSync(path.join(OUT, `${s.dir}.${k}.jpg`), Buffer.from(c.full, "base64"));
        fs.writeFileSync(path.join(OUT, `${s.dir}.${k}.first.jpg`), Buffer.from(c.view, "base64"));
      }
    }
    for (const [k, r] of refs) fs.writeFileSync(path.join(OUT, `_reference.${k}.jpg`), Buffer.from(r.desktop, "base64"));
    fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
  if (results.some((r) => !r.pass)) process.exitCode = 1;
}

async function publish() {
  for (const s of seeds) {
    if (only.length && !only.includes(s.dir)) continue;
    const r = await fetch(`${(process.env.APP_URL || "").replace(/\/$/, "")}/api/worker`, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}`, "content-type": "application/json" },
      body: JSON.stringify({ type: "built", id: s.id, html: s.html, notes: s.notes, brief: s.brief, seed: true }),
    });
    console.log(`${s.name}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    if (!r.ok) process.exitCode = 1;
  }
}

(process.argv[2] === "publish" ? publish() : check()).catch((e) => {
  console.error(e);
  process.exit(1);
});
