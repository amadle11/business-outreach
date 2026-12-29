import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

/** Every demo page follows the same wording rules, including the words its script writes. New demos are picked up by themselves. */
const DEMOS = fs.readdirSync("public/demo", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `public/demo/${d.name}/index.html`);
const read = (f: string) => fs.readFileSync(f, "utf8");

test("demos: not listed in search, no long dashes, nothing about where he works, and AI stays a choice", () => {
  assert.ok(DEMOS.length >= 5);
  for (const f of DEMOS) {
    const t = read(f);
    assert.match(t, /name="robots" content="noindex"/, f);
    assert.doesNotMatch(t, /[–—]/, f);
    assert.doesNotMatch(t, /\bNBA\b|employer|league|basketball|day job/i, f);
    assert.doesNotMatch(t, /add AI (?:to|that)|the AI (?:keeps|runs|that)|powered by AI|AI powered|hours saved|save \d|guarantee/i, f);
  }
});
test("trade demos say the data is made up, take a business name safely, and link to how he works", () => {
  for (const f of ["public/demo/print-shop/index.html", "public/demo/supplier-invoices/index.html"]) {
    const t = read(f);
    assert.match(t, /made up/, f);
    assert.match(t, /get\('for'\)[\s\S]*slice\(0,60\)/, f);
    assert.match(t, /textContent=\((?:shop|who)\?/, f);
    assert.match(t, /href="\/offer\/"/, f);
    const words = t.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<head[\s\S]*?<\/head>|<[^>]*>/g, " ");
    assert.doesNotMatch(words, / - |\b\w+-\w+\b|\d+ ?%/, f);
  }
});
