import { all, batch, run } from "./db";

/**
 * The wording (Anthony, Dec 27 2026): casual, like a person typing. No dashes, no hype, no prices, no promised numbers,
 * no made-up clients. Building tools that run the business better is the pitch; AI is only ever a method he can use or
 * skip. "Work full time" stays exactly that vague: never say where.
 */
const BIO = `Quick intro since I am a stranger in your inbox. I'm {{my_name}}, and I'm local: {{local}}. I went to Columbia for applied analytics and emerging technology, and I have been automating stuff through programming for almost 10 years. I work full time, and on the side I build websites and tools for businesses to pay down my student loans, so I am hungrier for this work than any agency you will talk to.`;

const START = `Two easy ways to start. A short paid audit, where I look at how the work moves today and tell you what I would fix first. Or a fixed scope build, where we agree on one tool and I build it.`;

const OUT = `If you're not interested, I'd really appreciate a quick reply so I don't keep bothering you. My girlfriend already tells me I'm annoying enough.

Otherwise just reply here, or call or text me at {{my_phone}}.

{{my_name}}`;

const BEHIND = `The website is the easy part. What I really build is what runs behind it: connecting your data sources, cleaning up the stuff you do by hand, invoice management, reporting. Calls, reviews and questions from your site can land in the same place. AI where it actually helps, or none at all if you would rather keep it simple. It's all laid out under the sample.`;

export const DEFAULT_SYSTEMS_SUBJECT = "{{business_name}}: a tool I could build you (try it)";
export const DEFAULT_SYSTEMS_BODY = `Hi {{business_name}} team,

I'm guessing some of your day still runs on a spreadsheet, a whiteboard and one person who remembers everything. The jobs live in one spot, the invoices in another, and somebody puts the weekly report together by hand.

I build the tool that puts all of that in one place. Here is a small working one you can click around in. The jobs and numbers in it are made up. The idea is to picture yours:

{{preview_url}}

${BIO}

I can build it with AI where it actually helps, or we stay away from AI and I just build you a solid custom tool. Your call.

${START}

${OUT}`;

export const DEFAULT_AUTOMATIONS_SUBJECT = "{{business_name}}: the report nobody should be making by hand";
export const DEFAULT_AUTOMATIONS_BODY = `Hi {{business_name}} team,

I'm guessing somebody there loses part of every week to copy and paste. Pull the numbers, fix the spreadsheet, chase the invoice, send the report, then do it all again next week.

I connect the systems you already use so that work does itself. Here is a one page before and after: a weekly report put together by hand, then the same report putting itself together. The business in it is made up, but the mess might look familiar:

{{preview_url}}

${BIO}

I can use AI where it actually helps, or we stay away from AI and I just connect your tools the plain way. You pick.

${START}

${OUT}`;

export const DEFAULT_FOLLOWUP_OPS_SUBJECT = "Re: the demo I sent {{business_name}}";
export const DEFAULT_FOLLOWUP_OPS_BODY = `Hi again,

Bumping this in case it got buried. The demo is still up:

{{preview_url}}

If there is one thing your team does by hand every week and hates, reply with it and I'll tell you honestly if I can fix it.

If it's not for you, just reply "no thanks" and I'll stop bugging you, promise.

{{my_name}}
{{my_phone}}`;

export const DEFAULT_EMAIL_SUBJECT = "{{business_name}}: I built you a website (free sample)";
export const DEFAULT_EMAIL_BODY = `Hi {{business_name}} team,

I went looking for {{business_name}} online and couldn't find a website, so anyone searching in {{town}} has nowhere to land. I built you one:

{{preview_url}}

${BIO}

It's not perfect yet, and I'd want your feedback and guidance on it. If you like where it's going, I'll finish it with you and put it on your own domain, and I'll keep at it until you're fully satisfied.

${BEHIND}

${OUT}`;

export const DEFAULT_OUTDATED_SUBJECT = "{{business_name}}: I redid your website (free sample)";
export const DEFAULT_OUTDATED_BODY = `Hi {{business_name}} team,

I checked out {{current_site}} and spotted a few things that might be costing you customers:
{{site_issues}}

So I built you a new one that works on phones:

{{preview_url}}

${BIO}

It's not perfect yet, and I'd want your feedback and guidance on it. If you like where it's going, I'll finish it with you and put it on your domain, and I'll keep at it until you're fully satisfied.

${BEHIND}

${OUT}`;

export const DEFAULT_FOLLOWUP_SUBJECT = "Re: your free website, {{business_name}}";
export const DEFAULT_FOLLOWUP_BODY = `Hi again,

Bumping this in case it got buried. Your free sample is still up:

{{preview_url}}

If it's not for you, just reply "no thanks" and I'll stop bugging you, promise. If it is, or if there's something your team does by hand every week that you'd love to never do again, reply here or call or text me at {{my_phone}}.

{{my_name}}`;

export const SHORE_TOWNS = "Wildwood\nNorth Wildwood\nWildwood Crest\nRio Grande\nCape May\nCape May Court House\nStone Harbor\nAvalon\nSea Isle City\nOcean City\nSomers Point\nLinwood\nNorthfield\nEgg Harbor Township\nMargate City\nVentnor City";

export const DEFAULT_CATEGORIES = [
  "restaurant",
  "pizza",
  "deli",
  "bakery",
  "cafe",
  "barber shop",
  "hair salon",
  "nail salon",
  "auto repair",
  "auto body shop",
  "plumber",
  "electrician",
  "HVAC contractor",
  "roofing contractor",
  "landscaping",
  "house cleaning service",
  "painter",
  "general contractor",
  "pet grooming",
  "tailor",
  "florist",
  "laundromat",
  "tattoo shop",
  "boat repair",
];

/** The second lane: businesses big enough to have office work (Systems and Automations). */
export const OPS_CATEGORIES = [
  "commercial printer", "wholesale distributor", "mechanical contractor", "accounting firm", "property management company", "building supply company",
  "medical clinic", "manufacturer", "electrical contractor office", "staffing agency", "equipment rental company", "commercial cleaning company",
  "fire protection contractor", "freight company", "physical therapy clinic", "food distributor", "sign company", "insurance agency", "fence company", "catering company",
];
export const OPS_TOWNS = [
  "Fairfield", "Clifton", "Secaucus", "Hackensack", "Totowa", "Carlstadt", "Parsippany", "Newark", "Paterson", "East Hanover", "Moonachie", "Elizabeth",
  "Egg Harbor Township", "Edison", "Pleasantville", "Vineland", "Kearny", "Bloomfield", "Millville", "Cherry Hill",
];

export const DEFAULTS: Record<string, string> = {
  my_name: "Anthony",
  my_phone: "",
  // {{local}} in messages: the shore line for businesses in shore_towns, otherwise my_area.
  my_area: "I live in Nutley",
  my_area_shore: "I grew up in Wildwood and my mom's in Somers Point",
  shore_towns: SHORE_TOWNS,
  mailing_address_line1: "",
  mailing_address_line2: "",
  mailing_city: "",
  mailing_state: "NJ",
  mailing_zip: "",
  towns: "Nutley, NJ\nWildwood, NJ\nRutherford, NJ\nNorth Wildwood, NJ\nLyndhurst, NJ\nWildwood Crest, NJ\nNorth Arlington, NJ\nRio Grande, NJ\nKearny, NJ\nCape May, NJ\nBelleville, NJ\nCape May Court House, NJ\nBloomfield, NJ\nStone Harbor, NJ\nGlen Ridge, NJ\nAvalon, NJ\nMontclair, NJ\nSea Isle City, NJ\nClifton, NJ\nOcean City, NJ\nEast Rutherford, NJ\nSomers Point, NJ\nCarlstadt, NJ\nLinwood, NJ\nLodi, NJ\nNorthfield, NJ\nPassaic, NJ\nEgg Harbor Township, NJ\nHackensack, NJ\nMargate City, NJ\nVentnor City, NJ",
  categories: DEFAULT_CATEGORIES.join("\n"),
  weekly_lead_cap: "30",
  live_sending: "0",
  email_subject: DEFAULT_EMAIL_SUBJECT,
  email_body: DEFAULT_EMAIL_BODY,
  followup_enabled: "1",
  followup_days: "5",
  followup_subject: DEFAULT_FOLLOWUP_SUBJECT,
  followup_body: DEFAULT_FOLLOWUP_BODY,
  followup_subject_ops: DEFAULT_FOLLOWUP_OPS_SUBJECT,
  followup_body_ops: DEFAULT_FOLLOWUP_OPS_BODY,
  email_subject_systems: DEFAULT_SYSTEMS_SUBJECT,
  email_body_systems: DEFAULT_SYSTEMS_BODY,
  email_subject_automations: DEFAULT_AUTOMATIONS_SUBJECT,
  email_body_automations: DEFAULT_AUTOMATIONS_BODY,
  // Two of every three searches look for Systems and Automations leads. "0" turns that lane off.
  ops_lane: "1",
  ops_categories: OPS_CATEGORIES.join("\n"),
  ops_towns: OPS_TOWNS.map((t) => `${t}, NJ`).join("\n"),
  ops_cursor: "0",
  search_cursor: "0",
  run_batch: "",
  last_batch: "",
  // Which businesses to look for: "outdated" (have a website that looks old/broken), "no_site", or "both".
  lead_types: "outdated",
  min_outdated_score: "35",
  email_subject_outdated: DEFAULT_OUTDATED_SUBJECT,
  email_body_outdated: DEFAULT_OUTDATED_BODY,
  run_added: "0",
  run_searches: "0",
  last_inbox_check: "",
  last_weekly_done: "",
  min_reviews: "0",
  autopilot: "0",
  email_optout_line: "1",
};

export type Settings = typeof DEFAULTS;

/** Bump when the default message wording changes: saved copies are replaced once. */
const TEMPLATES_VERSION = "7";
const TEMPLATE_KEYS = [
  "email_subject", "email_body", "followup_subject", "followup_body", "email_subject_outdated", "email_body_outdated",
];

export async function getSettings(): Promise<Settings> {
  let rows = await all<{ key: string; value: string }>("SELECT key, value FROM settings");
  if ((rows.find((r) => r.key === "templates_version")?.value || "1") !== TEMPLATES_VERSION) {
    // The wording being replaced is kept under "before_<version>_<name>", so nothing Anthony typed is lost.
    // One call for all of it: the page and its frame both get here at once, and one call each used to add up to more
    // than the 50 the hosting plan allows, which crashed the first page opened after a wording change.
    await batch([
      ...TEMPLATE_KEYS.flatMap((k) => [
        { sql: "INSERT OR IGNORE INTO settings (key, value) SELECT ?, value FROM settings WHERE key = ?", args: [`before_${TEMPLATES_VERSION}_${k}`, k] },
        { sql: "DELETE FROM settings WHERE key = ?", args: [k] },
      ]),
      // Old defaults that were replaced: drop them so the new ones apply (anything you edited stays).
      { sql: "DELETE FROM settings WHERE key = 'my_area' AND value = 'New Jersey'" },
      { sql: "DELETE FROM settings WHERE key = 'towns' AND value IN (?, ?)", args: ["Somers Point, NJ\nWildwood, NJ\nNutley, NJ", "Somers Point, NJ\r\nWildwood, NJ\r\nNutley, NJ"] },
      // Anthony, Dec 27: the opt-out line is on. It can still be switched off in Settings.
      { sql: "DELETE FROM settings WHERE key = 'email_optout_line'" },
      { sql: "INSERT INTO settings (key, value) VALUES ('templates_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", args: [TEMPLATES_VERSION] },
    ]);
    rows = await all<{ key: string; value: string }>("SELECT key, value FROM settings");
  }
  const s: Settings = { ...DEFAULTS };
  for (const r of rows) s[r.key] = r.value;
  return s;
}

export async function setSetting(key: string, value: string) {
  await run(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

export function lines(s: string): string[] {
  return s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

export function appUrl(): string {
  return (process.env.APP_URL || process.env.URL || "http://localhost:3000").replace(/\/$/, "");
}

export function mailingAddressText(s: Settings): string {
  if (!s.mailing_address_line1) return "";
  return [
    s.mailing_address_line1,
    s.mailing_address_line2,
    [s.mailing_city, s.mailing_state].filter(Boolean).join(", ") + " " + s.mailing_zip,
  ]
    .map((x) => x.trim())
    .filter(Boolean)
    .join(", ");
}

/** What is still missing before live sending can work. */
export function setupProblems(s: Settings): string[] {
  return [
    (!process.env.GMAIL_ADDRESS || !process.env.GMAIL_APP_PASSWORD) && "the Gmail address and app password are not set",
    !s.my_phone && "your phone number is empty in Settings",
    s.email_optout_line === "1" && !s.mailing_address_line1 && "the mailing address under the opt out line is empty in Settings",
  ].filter((x): x is string => !!x);
}
