import test from "node:test";
import assert from "node:assert/strict";
import { tradesOf, wrongTrade, textOf } from "../lib/trade";

const nj = { name: "NJ Cleaning LLC", category: "Services" };

test("plumbing copy on a cleaning company's sample is caught (Muse, Dec 22)", () => {
  const html = `<h1>NJ Cleaning LLC</h1><h2>Need a plumber?</h2><p>All Valley Plumbing has served the shore for years.</p><p>Deep cleaning for homes.</p>`;
  const r = wrongTrade(textOf(html), nj);
  assert.ok(r);
  assert.match(r!, /plumbing/);
  assert.match(r!, /Need a plumber/);
  assert.match(r!, /All Valley Plumbing/);
});

test("a clean cleaning-company page passes, even with its own name and nearby words", () => {
  const html = `<h1>NJ Cleaning LLC</h1><p>House cleaning, deep cleans and move-out cleaning in Egg Harbor Township.</p><p>Regular cleaning, weekly or every other week.</p>`;
  assert.equal(wrongTrade(textOf(html), nj), null);
});

test("trades that go together are allowed; services are not mistaken for business names", () => {
  const plumber = { name: "Martin & Sons Plumbing & Heating", category: "Plumber" };
  assert.equal(wrongTrade("Boilers, furnaces and water heaters. Drain Cleaning and Emergency Plumbing, day or night.", plumber), null);
  const hvac = { name: "Sweeney & Son HVAC", category: "HVAC contractor" };
  assert.equal(wrongTrade("Furnace repair, heat pumps and Duct Cleaning. Our electricians handle the wiring too.", hvac), null);
  const body = { name: "NJ Auto Body", category: "Auto body shop" };
  assert.equal(wrongTrade("Collision repair, paint matching and a full detail: interior deep cleaning included. Deep clean before pickup.", body), null);
});

test("one stray word is not enough, two are", () => {
  const elec = { name: "Wire Wiz Electrician Services", category: "Electrician" };
  assert.equal(wrongTrade("Panels, lighting and wiring. We work alongside your plumber when walls are open.", elec), null);
  assert.match(wrongTrade("Plumbing repairs and water heaters, plus panel upgrades.", elec) ?? "", /plumbing/);
});

test("a diner mentioning boats is fine; a diner naming a plumber is not", () => {
  const diner = { name: "Surfside West Diner", category: "Diner" };
  assert.equal(wrongTrade("Breakfast all day. Watch the boats come in. Boats, bikes and boardwalk.", diner), null);
  assert.match(wrongTrade("Breakfast all day. Call All Valley Plumbing for leaks.", diner) ?? "", /All Valley Plumbing/);
});

test("trades come from the name and category", () => {
  assert.deepEqual(tradesOf(nj), ["cleaning"]);
  assert.deepEqual(tradesOf({ name: "Bud's Outboard Marine Inc.", category: "Suppliers" }), ["marine"]);
  assert.deepEqual(tradesOf({ name: "Sweeney & Son HVAC", category: "HVAC contractor" }), ["hvac"]);
});

test("landscape lighting is an electrician's own work, but landscaping still isn't", () => {
  const b = { name: "Wilder Electrical Contracting", category: "Electrician" };
  assert.equal(wrongTrade("Panels and outlets. Landscape lighting for the front walk. We bury landscape lights and landscape and security lighting.", b), null);
  assert.match(wrongTrade("Panels and outlets. We do landscape design. Landscape crews and mulch every spring.", b) ?? "", /landscaping/);
  assert.match(wrongTrade("Mulch, lawn care and landscape lighting.", b) ?? "", /landscaping/);
});

test("an electrician who fits roof deicing cable can say shingles, but not sell roofing", () => {
  const b = { name: "Wilder Electrical Contracting", category: "Electrician" };
  assert.equal(wrongTrade("Water backs up under your shingles. We fasten cable to the shingles.", b), null);
  assert.match(String(wrongTrade("New shingles, and roofing repairs. Our roofers replace shingles.", b)), /roofing/);
});
