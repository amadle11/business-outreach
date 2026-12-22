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
  const { emailIssue } = await import("../lib/email-gate");
  const emailProblem = (b: { name: string; email: string; listed_website: string; email_note?: string }) => emailIssue({ email_note: null, ...b })?.reason ?? null;
  const diner = { name: "Surfside West Diner", listed_website: "https://surfsidewest.com" };
  assert.match(emailProblem({ ...diner, email: "sommeliers@centennialwineandspirits.com" })!, /another business's address/);
  assert.equal(emailProblem({ ...diner, email: "sommeliers@centennialwineandspirits.com", email_note: "entered by you" }), null);
  assert.match(emailProblem({ name: "NJ Cleaning LLC", listed_website: "mynjcleaningservices.com", email: "mailto.info@mynjcleaningservices.com" })!, /"mailto" stuck/);
  assert.equal(emailProblem({ name: "NJ Cleaning LLC", listed_website: "mynjcleaningservices.com", email: "info@mynjcleaningservices.com" }), null);
  // A personal mailbox stays out until it's seen on their site or confirmed.
  const elite = { name: "Elite Complete Auto Care", listed_website: "eliteautobodyinc.com", email: "eliteauto@aol.com" };
  assert.match(emailProblem(elite)!, /personal aol\.com address/);
  assert.equal(emailProblem({ ...elite, email_note: "on their website" }), null);
  assert.equal(emailProblem({ name: "Wire Wiz Electrician Services", listed_website: "wirewizelectricianservices.com", email: "office@awirewiz.com" }), null);
});

test("a mistyped mailto link never becomes part of the address (Dec 22)", () => {
  // The footer link has a dot where the colon belongs, so "mailto.info@" was saved.
  const footer = '<a href="http://mailto.info@bobscleaning.test">info@bobscleaning.test</a>';
  assert.deepEqual(extractEmails(footer), ["info@bobscleaning.test"]);
  assert.deepEqual(extractEmails('<a href="http://mailto.info@bobscleaning.test">Email us</a>'), ["info@bobscleaning.test"]);
  assert.deepEqual(extractEmails('<a href="http://mailto:info@bobscleaning.test">Email us</a>'), ["info@bobscleaning.test"]);
});

test("on a hacked site a mailbox must match the business's name", async () => {
  const { bestEmail, looksHacked } = await import("../lib/audit");
  assert.equal(looksHacked("Slot Gacor and judi online"), true);
  assert.equal(looksHacked("Two minutes from the casino. Online ordering."), false);
  const site = "https://shorelinediner.test";
  assert.equal(bestEmail(["winbig77@gmail.com"], site, "Shoreline Diner", true).email, null);
  assert.equal(bestEmail(["shorelinediner@gmail.com"], site, "Shoreline Diner", true).email, "shorelinediner@gmail.com");
  assert.equal(bestEmail(["info@shorelinediner.test"], site, "Shoreline Diner", true).email, "info@shorelinediner.test");
  assert.equal(bestEmail(["owner77@gmail.com"], site, "Shoreline Diner").email, "owner77@gmail.com");
});

test("never looks for contact pages on Facebook, where /contact-us is somebody else (Dec 22)", async () => {
  const { onSharedSite } = await import("../lib/audit");
  for (const u of ["https://www.facebook.com/somediner/", "https://m.facebook.com/x", "instagram.com/shop", "https://linktr.ee/shop"]) assert.equal(onSharedSite(u), true, u);
  for (const u of ["https://surfsidewest.com", "https://notfacebook.com", "https://xbox.com", "https://maxx.com"]) assert.equal(onSharedSite(u), false, u);
});

test("the lead search judges every address on the site and keeps looking past someone else's", async () => {
  const { auditSite } = await import("../lib/audit");
  const real = globalThis.fetch;
  const pages: Record<string, string> = {
    "/": '<p>Wine by <a href="mailto:orders@bigwinestore.test">Big Wine</a></p><a href="/contact">Contact</a>',
    "/contact": '<a href="mailto:hello@shorelinediner.test">Write to us</a>',
  };
  globalThis.fetch = (async (u: string | URL) => {
    const url = new URL(String(u));
    const res = new Response(pages[url.pathname] ?? "", { status: pages[url.pathname] ? 200 : 404, headers: { "content-type": "text/html" } });
    Object.defineProperty(res, "url", { value: url.toString() });
    return res;
  }) as typeof fetch;
  try {
    assert.deepEqual((await auditSite("https://shorelinediner.test", "Shoreline Diner")).emails, ["hello@shorelinediner.test"]);
    pages["/contact"] = "<p>Call us</p>";
    assert.deepEqual((await auditSite("https://shorelinediner.test", "Shoreline Diner")).emails, []);
  } finally {
    globalThis.fetch = real;
  }
});
