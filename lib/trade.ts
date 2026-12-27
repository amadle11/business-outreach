/**
 * Catches a sample that talks about the wrong trade: plumbing copy on a cleaning company's site
 * ("Need a plumber?", "All Valley Plumbing"), which Muse found on Dec 22. A local owner notices that at once.
 *
 * The business's own trade comes from its name and Google category. Another trade counts as wrong when its words
 * show up at least twice, when the page asks "Need a plumber?" style questions for it, or when it names another
 * business of that trade ("All Valley Plumbing"). Trades that often go together (plumbing and heating, auto body
 * and paint) are allowed side by side.
 */
export type Trade =
  | "plumbing"
  | "hvac"
  | "electrical"
  | "cleaning"
  | "auto"
  | "marine"
  | "landscaping"
  | "roofing"
  | "painting"
  | "pest";

const WORDS: Record<Trade, RegExp[]> = {
  plumbing: [/\bplumb(?:er|ers|ing)\b/gi, /\bwater heaters?\b/gi, /\bdrain cleaning\b/gi, /\bclogged (?:drains?|toilets?|pipes?|sinks?)\b/gi, /\bsewer lines?\b/gi],
  hvac: [/\bhvac\b/gi, /\bfurnaces?\b/gi, /\bair condition(?:ing|ers?)\b/gi, /\bheat pumps?\b/gi, /\bductwork\b/gi, /\bboilers?\b/gi],
  electrical: [/\belectricians?\b/gi, /\belectrical (?:work|panels?|repairs?|contractors?|services?)\b/gi, /\bpanel upgrades?\b/gi, /\bcircuit breakers?\b/gi, /\brewiring\b/gi],
  cleaning: [/\bhouse ?cleaning\b/gi, /\bcleaning (?:services?|company|crew|team)\b/gi, /\bmaid services?\b/gi, /\bjanitorial\b/gi, /\bdeep clean(?:s|ing)?\b/gi, /\bmove[- ](?:in|out) clean/gi],
  auto: [/\bauto (?:repair|body|shop|service)\b/gi, /\boil changes?\b/gi, /\bcollision repair\b/gi, /\bbrake (?:jobs?|repairs?|pads?)\b/gi, /\btransmissions?\b/gi, /\bcheck engine\b/gi],
  marine: [/\boutboards?\b/gi, /\bboats?\b/gi, /\bmarinas?\b/gi, /\bwinteriz(?:e|ing|ation)\b/gi],
  landscaping: [/\blandscap(?:e|ing|ers?)\b/gi, /\blawn (?:care|mowing|service)\b/gi, /\bmulch(?:ing)?\b/gi, /\bhardscap(?:e|ing)\b/gi],
  roofing: [/\broof(?:er|ers|ing)\b/gi, /\bshingles\b/gi, /\broof (?:repairs?|replacements?|leaks?)\b/gi],
  painting: [/\bhouse painting\b/gi, /\b(?:interior|exterior) painting\b/gi, /\bpainters\b/gi, /\bpainting contractors?\b/gi],
  pest: [/\bpest control\b/gi, /\bexterminat(?:or|ors|ion|ing)\b/gi, /\btermites?\b/gi],
};

/** "Need a plumber?" style lines are a giveaway even once. */
const NEED: [RegExp, Trade][] = [
  [/\bneed an? (?:plumber|plumbing)\b/i, "plumbing"],
  [/\bneed an? (?:hvac|heating|furnace|ac|a\/c) (?:tech|technician|contractor|repair|service)\b/i, "hvac"],
  [/\bneed an? electrician\b/i, "electrical"],
  [/\bneed an? (?:cleaner|cleaning service|maid)\b/i, "cleaning"],
  [/\bneed an? (?:mechanic|auto repair)\b/i, "auto"],
  [/\bneed an? roofer\b/i, "roofing"],
  [/\bneed an? painter\b/i, "painting"],
  [/\bneed an? exterminator\b/i, "pest"],
];

/** Another business named with a trade word: "All Valley Plumbing", "Smith Electric". */
const NAMED: [RegExp, Trade][] = [
  [/\b(?:[A-Z][\w'&.-]*\s+){1,3}(?:Plumbing|Plumbers)\b/g, "plumbing"],
  [/\b(?:[A-Z][\w'&.-]*\s+){1,3}(?:HVAC|Heating (?:&|and) (?:Air|Cooling))\b/g, "hvac"],
  [/\b(?:[A-Z][\w'&.-]*\s+){1,3}(?:Electric|Electrical|Electricians)\b/g, "electrical"],
  [/\b(?:[A-Z][\w'&.-]*\s+){1,3}(?:Cleaning|Maids)\b/g, "cleaning"],
  [/\b(?:[A-Z][\w'&.-]*\s+){1,3}(?:Roofing)\b/g, "roofing"],
  [/\b(?:[A-Z][\w'&.-]*\s+){1,3}(?:Landscaping)\b/g, "landscaping"],
  [/\b(?:[A-Z][\w'&.-]*\s+){1,3}(?:Pest Control|Exterminating)\b/g, "pest"],
];

/** Words that make "<word> Plumbing" a service rather than a business name. */
const GENERIC = new Set(
  "a an the our your their all and & of for in on with professional commercial residential emergency expert quality licensed affordable reliable same day fast local full service services best top complete general home house office drain duct gutter sewer chimney dryer vent pressure power window carpet upholstery tile grout floor deep move out in post construction spring fall seasonal regular weekly monthly one time free certified trusted honest friendly family owned operated new jersey nj south north county shore auto car truck boat marine".split(" "),
);

/** Trades that are normally done by the same business. */
const NEIGHBORS: Partial<Record<Trade, Trade[]>> = {
  plumbing: ["hvac"],
  hvac: ["plumbing", "electrical"],
  electrical: ["hvac"],
  auto: ["painting", "cleaning"],
  marine: ["auto"],
  roofing: ["painting"],
  painting: ["roofing"],
  landscaping: ["cleaning"],
};

/** Plain words a business uses for its own trade, read from its name and Google category. */
const OWN: [RegExp, Trade][] = [
  [/plumb|water heater|drain|sewer/i, "plumbing"],
  [/hvac|heating|air condition|cooling|furnace|heat pump/i, "hvac"],
  [/electric/i, "electrical"],
  [/clean|maid|janitor/i, "cleaning"],
  [/\bauto|\bcar\b|mechanic|body shop|collision|tire|transmission|motor/i, "auto"],
  [/marine|boat|outboard|marina/i, "marine"],
  [/landscap|lawn|garden|tree/i, "landscaping"],
  [/roof|gutter|siding/i, "roofing"],
  [/paint/i, "painting"],
  [/pest|extermin|termite/i, "pest"],
];

export function tradesOf(b: { name: string; category?: string | null; primary_type?: string | null }): Trade[] {
  const hay = `${b.name} ${b.category ?? ""} ${(b.primary_type ?? "").replace(/_/g, " ")}`;
  return [...new Set(OWN.filter(([re]) => re.test(hay)).map(([, t]) => t))];
}

/** The page's words, without its scripts, styles and tags. */
export function textOf(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;|&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Null when the page fits the business's trade, otherwise a plain sentence saying what's wrong, with the words
 * that gave it away. `text` is visible text (use textOf for HTML).
 */
export function wrongTrade(text: string, b: { name: string; category?: string | null; primary_type?: string | null }): string | null {
  const own = tradesOf(b);
  const ok = new Set<Trade>([...own, ...own.flatMap((t) => NEIGHBORS[t] ?? [])]);
  // The business's own name never counts against it ("NJ Cleaning" is not a cleaning competitor).
  let body = text.split(b.name).join(" ");
  // An electrician puts in landscape lighting. That is their own trade, not a landscaper's.
  if (own.includes("electrical")) body = body.replace(/\blandscape(?:\s+(?:and|&)\s+\w+)?\s+(?:lighting|lights?|wiring|fixtures?|transformers?)\b/gi, " ");
  const found = new Map<Trade, Set<string>>();
  const note = (t: Trade, s: string) => {
    if (ok.has(t)) return;
    if (!found.has(t)) found.set(t, new Set());
    found.get(t)!.add(s.trim());
  };
  const strong = new Set<Trade>();
  for (const [re, t] of NEED) {
    const m = body.match(re);
    if (m && !ok.has(t)) {
      note(t, m[0]);
      strong.add(t);
    }
  }
  for (const [re, t] of NAMED)
    for (const m of body.matchAll(re)) {
      if (ok.has(t)) continue;
      // "Drain Cleaning", "Emergency Plumbing", "Our Cleaning": a service, not another business's name.
      const lead = m[0].split(/\s+/).slice(0, -1).map((w) => w.toLowerCase().replace(/[^a-z&]/g, ""));
      if (lead.every((w) => GENERIC.has(w))) continue;
      note(t, m[0]);
      strong.add(t);
    }
  const counts = new Map<Trade, number>();
  for (const [t, res] of Object.entries(WORDS) as [Trade, RegExp[]][]) {
    if (ok.has(t)) continue;
    for (const re of res)
      for (const m of body.matchAll(re)) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
        note(t, m[0]);
      }
  }
  // Materials turn up in other trades' real work: an electrician who fits roof deicing cable writes "shingles". They
  // only count beside a word for the trade itself ("roofer", "lawn care").
  const material = /^(?:shingles|mulch(?:ing)?|boilers?|furnaces?|boats?|transmissions?)$/i;
  for (const [t, words] of found) if (!strong.has(t) && [...words].every((w) => material.test(w))) found.delete(t);
  // With no trade in its name or category (a diner, a shop), only the unmistakable signs count:
  // a beach-town diner may well mention boats twice.
  const bad = [...found.keys()].filter((t) => strong.has(t) || (own.length > 0 && (counts.get(t) ?? 0) >= 2));
  if (!bad.length) return null;
  const what = own.length ? `${own.join(" / ")} business` : "business";
  return bad
    .map((t) => `wrong trade: the page talks about ${t} (${[...found.get(t)!].slice(0, 4).map((s) => `"${s}"`).join(", ")}) but ${b.name} is a ${what}`)
    .join("; ");
}
