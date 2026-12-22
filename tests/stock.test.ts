import test from "node:test";
import assert from "node:assert/strict";
import { hasStock, kindOf } from "../lib/stock";
import { KITS } from "../lib/sitekit";

test("photos and copy match the trade", () => {
  // Electricians, cleaners and other trades used to get plumbing photos.
  assert.equal(kindOf("Electrician", "home", "Wilder Electrical Contracting"), "electrical");
  assert.equal(kindOf("Service", "home", "NJ Cleaning LLC"), "cleaning");
  assert.equal(kindOf("Service", "home", "Wire Wiz Electrician Services"), "electrical");
  assert.equal(kindOf("Roofing contractor", "home", "Shore Roofing"), "trade");
  assert.equal(kindOf("Plumber", "home", "Bob's"), "plumbing");
  assert.equal(kindOf("Steak house", "food", "The Grill"), "restaurant");
  assert.equal(hasStock("electrical"), false);
  assert.equal(hasStock("trade"), false);
  for (const k of ["electrical", "trade"]) assert.ok(KITS[k]);
});
