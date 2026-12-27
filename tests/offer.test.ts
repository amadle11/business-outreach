import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BUNDLES, SERVICES, canGoLive, contrast, leadOffer, offerLook } from "../lib/offer";
import { DEFAULTS } from "../lib/settings";
import { composeEmail } from "../lib/outreach";
import { opsTracks, parseTracks } from "../lib/tracks";
import type { Business } from "../lib/types";

process.env.DATABASE_URL = `file:${fs.mkdtempSync(path.join(os.tmpdir(), "offer-"))}/t.db`;
const EMAILS = ["email_subject", "email_body", "email_subject_outdated", "email_body_outdated", "followup_subject", "followup_body", "email_subject_systems", "email_body_systems", "email_subject_automations", "email_body_automations", "followup_subject_ops", "followup_body_ops"];
const FIRST = EMAILS.filter((k) => k.startsWith("email_body"));
const biz = { id: 1, name: "Test Diner", slug: "test", token: "t", city: "Nutley", address: "", category: "Diner", lead_type: "no_site", site_issues: "[]", tracks: "sites" } as unknown as Business;
/** The words a person reads on a page: no styles, no tags, no code outside quotes. */
const PAGES = ["public/demo/systems/index.html", "public/demo/automations/index.html", "public/demo/reviews/index.html", "public/offer/index.html"];
const seen = (f: string) => fs.readFileSync(f, "utf8").replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<head[\s\S]*?<\/head>|<[^>]*>/g, " ");

test("outreach: no dashes, prices, promised numbers or leftover blanks", () => {
  for (const k of EMAILS) {
    assert.doesNotMatch(DEFAULTS[k], /[-–—]/, `${k} has a dash`);
    assert.doesNotMatch(DEFAULTS[k], /\$|\d+ ?%|_price|guarantee|double your|clients like|testimonial/i, k);
  }
  for (const tracks of ["sites", "systems", "automations"]) for (const kind of ["first", "followup"] as const) assert.doesNotMatch(composeEmail({ ...biz, tracks }, DEFAULTS, kind).text, /\{\{/);
});
test("the pitch is tools that run the business, never AI bolted onto a website; AI is a choice", () => {
  const all = [...EMAILS.map((k) => DEFAULTS[k]), JSON.stringify(SERVICES), fs.readFileSync("app/p/[slug]/Offer.tsx", "utf8"), ...PAGES.map((f) => fs.readFileSync(f, "utf8"))];
  for (const t of all) assert.doesNotMatch(t, /add AI (?:to|that)|the AI (?:keeps|runs|that)|powered by AI|AI powered/i);
  for (const k of FIRST) assert.match(DEFAULTS[k], /AI where it actually helps/, k);
  for (const k of ["email_body_systems", "email_body_automations"]) assert.match(DEFAULTS[k], /stay away from AI[\s\S]*short paid audit[\s\S]*fixed scope build/i, k);
  assert.match(seen("public/offer/index.html"), /Do I have to use AI\?\s+No\./);
});
test("every first email has who he is, and says where he works only as 'full time'", () => {
  for (const k of FIRST) {
    assert.match(DEFAULTS[k], /Columbia[\s\S]*almost 10 years[\s\S]*I work full time[\s\S]*student loans/, k);
    assert.doesNotMatch(DEFAULTS[k], /\bI work (?:at|for|with)\b|my (?:day )?job|employer|league|basketball/i, k);
  }
  for (const f of PAGES) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /employer|league|basketball|day job/i, f);
});
test("the public pages have no dashes, prices for our work, or invented results", () => {
  for (const f of PAGES) assert.doesNotMatch(seen(f), /[–—]| - |\b\w+-\w+\b|\d+ ?%|hours saved|save \d/i, f);
  assert.doesNotMatch(seen("public/offer/index.html"), /\$/);
});
test("each track gets its own email, demo link and follow up", () => {
  const e = (tracks: string, kind: "first" | "followup" = "first") => composeEmail({ ...biz, tracks }, DEFAULTS, kind);
  assert.match(e("systems,sites").text, /spreadsheet, a whiteboard[\s\S]*\/p\/test/);
  assert.match(e("automations").text, /copy and paste[\s\S]*\/p\/test/);
  assert.match(e("systems").html, /Open the demo/);
  assert.match(e("sites").html, /See your new website/);
  assert.match(e("automations", "followup").text, /The demo is still up/);
  const t = e("sites").text;
  assert.ok(t.indexOf("couldn't find a website") < t.indexOf("/p/test") && t.indexOf("/p/test") < t.indexOf("The website is the easy part"));
});
test("the opt out line and address go on every email, and Live waits for the address", async () => {
  const { setupProblems } = await import("../lib/settings");
  assert.match(composeEmail(biz, { ...DEFAULTS, mailing_address_line1: "1 Main St", mailing_city: "Town" }).text, /reply "stop"[\s\S]*1 Main St/);
  assert.match(setupProblems(DEFAULTS).join(), /mailing address/);
});
test("packages, services and prices: prices start empty, and calls can't go live without a provider", () => {
  assert.deepEqual(BUNDLES.map((b) => b.pick), [0, 2, 4]);
  assert.doesNotMatch(JSON.stringify([SERVICES, BUNDLES.map((b) => b.line)]), /\$|\d|%|per month/);
  assert.deepEqual(leadOffer({ offer: null }), { services: {}, bundle: null, once: null, monthly: null });
  assert.equal(canGoLive("calls"), false);
  assert.equal(canGoLive("reviews"), true);
});
test("tracks: old leads are websites, a lead can fit two, and nonsense falls back", () => {
  assert.deepEqual(parseTracks(null), ["sites"]);
  assert.deepEqual(parseTracks("systems, automations,systems,x"), ["systems", "automations"]);
  assert.equal(opsTracks("commercial printer in Clifton, NJ"), "systems,automations");
  assert.equal(opsTracks("accounting firm in Newark, NJ"), "automations,systems");
});
test("the section borrows the sample's look and stays readable, or falls back", () => {
  for (const accent of ["#ffd400", "#0b3d2e", "#ff5a45"]) {
    const l = offerLook({ design_print: JSON.stringify({ accent, display: "Bowlby One", body: "x'); evil" }) } as Business);
    assert.ok(contrast(l.accent, l.on) >= 4.5, accent); assert.equal(l.display, "Bowlby One"); assert.equal(l.body, null);
  }
  assert.equal(offerLook({ design_print: null } as Business).display, null);
});
test("review replies are written from the review, wait for a yes, and are never written twice", async () => {
  const { run, one } = await import("../lib/db");
  const { insertBusiness } = await import("../lib/businesses");
  const { decideReply, draftReply, drafts, queueReplies } = await import("../lib/reviews");
  assert.match(draftReply({ author: "Tom B", rating: 1, text: "Rude" }, { phone: "(609) 555-0100" }), /sorry, Tom\.[\s\S]*555-0100/);
  assert.doesNotMatch(draftReply({ author: "A Google user", rating: 5, text: "" }, { phone: null }), /, A\b|Google/);
  const id = await insertBusiness({ name: "Demo", profile: "home", reviews: [{ author: "Ann", rating: 5, text: "Friendly staff", when: "" }, { author: "Bo", rating: 2, text: "Late", when: "" }] });
  const b = (await one<Business>("SELECT * FROM businesses WHERE id=?", [id]))!;
  assert.equal(await queueReplies(b), 2);
  assert.equal(await queueReplies(b), 0);
  const [d] = await drafts(id);
  await decideReply(d.id, "approved", "Thanks Ann!");
  await decideReply(d.id, "skipped", "x");
  assert.deepEqual((await drafts(id)).map((x) => [x.status, x.author === "Ann" ? x.draft : ""]), [["waiting", ""], ["approved", "Thanks Ann!"]]);
  // No code path posts: the module never talks to the internet itself.
  assert.doesNotMatch(fs.readFileSync("lib/reviews.ts", "utf8"), /fetch\(|sendMail/);
  await run("DELETE FROM businesses");
});
test("a missed call never sends anything while there is no provider", async () => {
  const { missedCallPlan, provider } = await import("../lib/missed-call");
  assert.equal(provider(), null);
  assert.equal(missedCallPlan({ name: "Demo" }).ready, false);
});
test("moving old leads: calling is gone, nobody is lost", async () => {
  const { db, run, all } = await import("../lib/db");
  await run("INSERT INTO businesses (name, slug, token, status) VALUES ('Old Call Lead','ocl','ocl','to_call')");
  await run("UPDATE settings SET value='old' WHERE key='schema_version'");
  const { execFileSync } = await import("node:child_process");
  execFileSync("npx", ["tsx", "-e", "import('./lib/db').then(m=>m.db())"], { env: process.env });
  await db();
  assert.deepEqual((await all<{ status: string; tracks: string }>("SELECT status, tracks FROM businesses")).map((r) => [r.status, r.tracks]), [["new", "sites"]]);
});
