import test from "node:test";
import assert from "node:assert/strict";
import { compare, uniqueness, type Print } from "../lib/uniqueness";
import { copyProblems } from "../lib/copycheck";

const b = (kind: string, cols: number, media: number, dark = false) => ({ kind, cols, media, tall: 1, dark });
const diner: Print = {
  display: "Shrikhand", body: "Figtree", accent: "#00545c", grounds: [{ hex: "#ffb3a7", share: 0.7 }, { hex: "#ffffff", share: 0.3 }],
  hero: { media: "left", align: "left", size: 110 }, blocks: [b("hero", 2, 1), b("menu", 3, 2), b("story", 1, 0, true), b("hours", 4, 0)],
  photos: [{ url: "https://x.test/pancakes.jpg?w=900", hash: "ffff0000ffff0000" }], lines: ["Weekends are for pancakes", "Circle what sounds good"],
};
const marina: Print = {
  display: "Saira Stencil One", body: "Saira", accent: "#d2281c", grounds: [{ hex: "#c9d6db", share: 0.6 }, { hex: "#0d2f3f", share: 0.4 }],
  hero: { media: "below", align: "left", size: 120 }, blocks: [b("hero", 1, 0), b("brands", 2, 1), b("season", 4, 0, true), b("services", 2, 1), b("map", 2, 3)],
  photos: [{ url: "https://x.test/dock.jpg", hash: "00ff00ff00ff00ff" }], lines: ["Still the Evinrude shop"],
};

test("two different worlds pass", () => {
  assert.deepEqual(uniqueness(diner, [{ id: 2, name: "Marina", print: marina }]).problems, []);
});

test("each kind of sameness fails by itself", () => {
  const against = (p: Partial<Print>) => compare({ ...marina, ...p }, { id: 1, name: "Diner", print: diner }).problems.join("; ");
  assert.match(against({ display: "shrikhand" }), /same headline font/);
  assert.match(against({ accent: "#02565e" }), /nearly the same main color/);
  assert.match(against({ blocks: diner.blocks, hero: diner.hero }), /same section order.*same layout/);
  assert.match(against({ grounds: [{ hex: "#ffb0a5", share: 1 }], accent: "#0a6a70" }), /palette too close/);
  assert.match(against({ photos: [{ url: "http://x.test/pancakes.jpg?w=300", hash: null }] }), /same photo/);
  assert.match(against({ photos: [{ url: "http://y.test/copy.jpg", hash: "ffff0000ffff0001" }] }), /same photo/);
  assert.match(against({ lines: diner.lines }), /repeats its wording/);
});

test("filler and placeholder copy fails, real copy passes", () => {
  const lead = { name: "Harbor Painting", city: "Cape May", phone: "(609) 884-0000" };
  const real = "Harbor Painting scrapes, primes and paints old houses in Cape May. (609) 884-0000";
  assert.deepEqual(copyProblems(real, lead), []);
  assert.match(copyProblems(`${real} We pride ourselves on it. Look no further. Proudly serving you.`, lead).join(), /generic copy/);
  assert.match(copyProblems(`${real} Lorem ipsum`, lead).join(), /placeholder text/);
  assert.match(copyProblems("We paint houses.", lead).join(), /by its name.*never mentions Cape May.*phone number is missing/);
});
