import test from "node:test";
import assert from "node:assert/strict";
import { contactLinks, extractEmails } from "../lib/audit";

test("finds addresses however the site writes them", () => {
  const cases: Record<string, string> = {
    plain: "<p>Email info@bobsroofing.test today</p>",
    link: '<a href="mailto:info@bobsroofing.test?subject=Hi">Email</a>',
    entities: "<p>&#105;&#110;fo&#64;bobsroofing&#46;test</p>",
    hex: '<a href="&#x6d;ailto:&#x69;nfo&#x40;bobsroofing.test">Email us</a>',
    structured: '<script type="application/ld+json">{"@type":"LocalBusiness","email":"info@bobsroofing.test"}</script>',
    spelled: "<p>info [at] bobsroofing [dot] test</p>",
  };
  for (const [k, html] of Object.entries(cases)) assert.deepEqual(extractEmails(html), ["info@bobsroofing.test"], k);
});

test("ignores things that are not a business address", () => {
  assert.deepEqual(extractEmails('<img src="logo@2x.png"> a@sentry.io <script>var x="dev@agency.test"</script>'), []);
  assert.deepEqual(extractEmails('<a href="mailto:%E0%A4%A">broken</a>'), []);
  assert.deepEqual(extractEmails("<p>Meet us (at) noon. Open (at) 9.</p>"), []);
});

test("looks at contact pages first, never at files", () => {
  const html = '<a href="/about-us.html">About</a><a href="/files/contact.pdf">x</a><a href="contact.php">Contact</a><a href="mailto:contact@x.test">m</a>';
  assert.deepEqual(contactLinks(html, "https://x.test/home"), ["https://x.test/contact.php", "https://x.test/about-us.html"]);
});
