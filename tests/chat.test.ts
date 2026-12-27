import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

// The chat's answers, without a browser. Reading a real page is checked in scripts/demos.mjs.
const box: Record<string, unknown> = {};
vm.runInNewContext(fs.readFileSync("public/widget/chat.js", "utf8"), box);
type Facts = { lines: { text: string; head: string }[]; phone: string; email: string; address: string; hours: string[] };
const chat = box.AskThisPage as { answer: (f: Facts, q: string) => { found: boolean; text: string } };
const page: Facts = {
  phone: "(609) 555-0100", email: "", address: "12 Shore Rd, Somers Point, NJ", hours: ["Monday to Friday: 8 AM to 5 PM", "Sunday: closed"],
  lines: [["Outboard repair", ""], ["We service Yamaha and Mercury outboards from 2 to 300 horsepower.", "Outboard repair"], ["Winter storage includes shrink wrap.", "Storage"], ["Family owned since the seventies.", "About"]].map(([text, head]) => ({ text, head })),
};
const ask = (q: string) => chat.answer(page, q);

test("answers come from the page", () => {
  assert.match(ask("Are you open Sunday?").text, /Sunday: closed/);
  assert.match(ask("where are you located").text, /12 Shore Rd/);
  assert.match(ask("What's your phone number?").text, /555-0100/);
  assert.match(ask("Do you service Mercury outboards?").text, /Yamaha and Mercury/);
  assert.match(ask("winter storage").text, /shrink wrap/);
});
test("what isn't on the page is never guessed", () => {
  for (const q of ["How much is a tune up?", "Do you sell kayaks?", "What's your email?", "Can you fix my roof tomorrow night?", "asdf qwerty"]) {
    const r = ask(q);
    assert.equal(r.found, false, q);
    assert.match(r.text, /won't guess[\s\S]*555-0100/, q);
  }
});
