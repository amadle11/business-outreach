import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BUNDLES, SERVICES, contrast, offerLook } from "../lib/offer";
import { DEFAULTS } from "../lib/settings";
import { composeEmail } from "../lib/outreach";
import type { Business } from "../lib/types";

const TEMPLATES = ["email_subject", "email_body", "followup_body", "postcard_message", "email_body_outdated", "call_script", "call_script_outdated", "sms_message"];
const biz = { id: 1, name: "Test Diner", slug: "test", token: "t", city: "Nutley", address: "", category: "Diner", lead_type: "no_site", site_issues: "[]" } as unknown as Business;

test("no price and no made-up number anywhere in the offer or the outreach", () => {
  const offer = JSON.stringify([SERVICES, BUNDLES.map((b) => [b.name, b.line])]) + fs.readFileSync("app/p/[slug]/Offer.tsx", "utf8").split("const CSS")[0].replace(/<[^>]*>|\$\{[^}]*\}/g, "");
  assert.doesNotMatch(JSON.stringify([SERVICES, BUNDLES.map((b) => b.line)]), /\$|\d|%|per month/);
  assert.doesNotMatch(offer, /\$\d|\d+%|\d+ ?x\b/);
  for (const k of TEMPLATES) assert.doesNotMatch(DEFAULTS[k], /_price|\$/, k);
});
test("the email leads with the gap and the sample, then the add-ons", () => {
  const { text } = composeEmail(biz, DEFAULTS);
  const at = (s: string) => { const i = text.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("couldn't find a website") < at("/p/test") && at("/p/test") < at("The website is the start"));
  assert.doesNotMatch(text, /\{\{/);
});
test("packages: website only, any two, everything; content is not promised yet", () => {
  assert.deepEqual(BUNDLES.map((b) => b.pick), [0, 2, 4]);
  assert.equal(SERVICES.find((s) => s.key === "content")!.soon, true);
});
test("the section borrows the sample's look and stays readable, or falls back", () => {
  for (const accent of ["#ffd400", "#0b3d2e", "#ff5a45"]) {
    const l = offerLook({ design_print: JSON.stringify({ accent, display: "Bowlby One", body: "x'); evil" }) } as Business);
    assert.ok(contrast(l.accent, l.on) >= 4.5, accent); assert.equal(l.display, "Bowlby One"); assert.equal(l.body, null);
  }
  assert.equal(offerLook({ design_print: null } as Business).display, null);
});
