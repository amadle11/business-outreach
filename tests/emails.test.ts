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

test("picks the owner's address, never the web designer's", async () => {
  const { bestEmail } = await import("../lib/audit");
  assert.deepEqual(bestEmail(["design@shorewebstudio.com", "office@budsmarine.com", "info@budsmarine.com"], "https://www.budsmarine.com/"), {
    email: "info@budsmarine.com",
    why: "on their website, at their own domain",
  });
  assert.equal(bestEmail(["njcleaning609@gmail.com"], "njcleaning.com").email, "njcleaning609@gmail.com");
  const only = bestEmail(["hello@coastaldigitalmedia.com"], "https://ghauto.com");
  assert.equal(only.email, null);
  assert.match(only.why, /web designer/);
  assert.deepEqual(bestEmail([], "https://x.com"), { email: null, why: "" });
});

test("an address at another business's domain is not theirs (a diner's site linking a wine store, Dec 22)", async () => {
  const { emailOwner, bestEmail } = await import("../lib/audit");
  const diner = { name: "Surfside West Diner", listed_website: "https://surfsidewest.com" };
  assert.equal(emailOwner("orders@centennialwineandspirits.com", diner), "other");
  assert.equal(emailOwner("info@surfsidewest.com", diner), "own");
  assert.equal(emailOwner("eliteauto@aol.com", { name: "Elite Complete Auto Care", listed_website: "eliteautobodyinc.com" }), "mailbox");
  assert.equal(emailOwner("office@awirewiz.com", { name: "Wire Wiz Electrician Services", listed_website: "wirewizelectricianservices.com" }), "named");
  const r = bestEmail(["orders@centennialwineandspirits.com"], "https://surfsidewest.com", "Surfside West Diner");
  assert.equal(r.email, null);
  assert.match(r.why, /another business's address .*centennialwineandspirits\.com/);
  assert.equal(bestEmail(["orders@centennialwineandspirits.com", "surfsidewest@gmail.com"], "https://surfsidewest.com", "Surfside West Diner").email, "surfsidewest@gmail.com");
});

test("the send step refuses a broken or someone else's address, and trusts one Anthony typed (Muse, Dec 22)", async () => {
  const { emailProblem } = await import("../lib/audit");
  const diner = { name: "Surfside West Diner", listed_website: "https://surfsidewest.com" };
  assert.match(emailProblem({ ...diner, email: "sommeliers@centennialwineandspirits.com" })!, /another business's domain/);
  assert.equal(emailProblem({ ...diner, email: "sommeliers@centennialwineandspirits.com", email_note: "entered by you" }), null);
  assert.match(emailProblem({ name: "NJ Cleaning LLC", listed_website: "mynjcleaningservices.com", email: "mailto.info@mynjcleaningservices.com" })!, /extra characters/);
  assert.equal(emailProblem({ name: "NJ Cleaning LLC", listed_website: "mynjcleaningservices.com", email: "info@mynjcleaningservices.com" }), null);
  assert.equal(emailProblem({ name: "Elite Complete Auto Care", listed_website: "eliteautobodyinc.com", email: "eliteauto@aol.com" }), null);
  assert.equal(emailProblem({ name: "Wire Wiz Electrician Services", listed_website: "wirewizelectricianservices.com", email: "office@awirewiz.com" }), null);
});
