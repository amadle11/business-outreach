// Run: node --experimental-strip-types tests/address.test.mjs  (no installs needed)
// The weekly lead search crashed with "Cannot read properties of undefined (reading 'includes')"
// on every run from Dec 17, because Google sends some address parts without a `types` list.
import assert from "node:assert/strict";
import { addressPart } from "../lib/address.ts";

const parts = [
  { longText: "Suite 2" }, // no types at all: this is what crashed the search
  { longText: "12", shortText: "12", types: ["street_number"] },
  { longText: "Main Street", shortText: "Main St", types: ["route"] },
  { longText: "Sampletown", shortText: "Sampletown", types: ["locality", "political"] },
  { longText: "New Jersey", shortText: "NJ", types: ["administrative_area_level_1", "political"] },
  { longText: "07000", types: ["postal_code"] },
];

assert.equal(addressPart(parts, "administrative_area_level_1", true), "NJ");
assert.equal(addressPart(parts, "locality"), "Sampletown");
assert.equal(addressPart(parts, "route"), "Main Street");
assert.equal(addressPart(parts, "postal_code", true), "07000", "falls back to the long text");
assert.equal(addressPart(parts, "subpremise"), null);
assert.equal(addressPart(undefined, "locality"), null);
assert.equal(addressPart([{ longText: "x", types: undefined }], "locality"), null);
console.log("address.test: all passed");
