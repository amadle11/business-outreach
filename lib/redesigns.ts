import { all, batch, eventStmt } from "./db";
import type { Business } from "./types";

/**
 * Redesign: Anthony sends a sample back with a note. The old page and its pictures are kept only so the builder and the
 * quality check can see what the note was about; and the old page is taken down at once.
 */
export const NOTE_MAX = 1000;

export async function sendBack(b: Pick<Business, "id">, note: string, from: string) {
  const id = b.id;
  await batch([
    { sql: "DELETE FROM shots WHERE business_id=? AND kind IN ('before_desktop','before_mobile','before_html')", args: [id] },
    { sql: "UPDATE shots SET kind=replace(kind,'sample_','before_') WHERE business_id=? AND kind IN ('sample_desktop','sample_mobile')", args: [id] },
    { sql: "INSERT INTO shots (business_id, kind, data) SELECT id, 'before_html', custom_html FROM businesses WHERE id=? AND custom_html IS NOT NULL", args: [id] },
    {
      sql: `UPDATE businesses SET status='queued', redesign_note=?, custom_html=NULL, custom_built_at=NULL, design_print=NULL, qa_status=NULL, qa_score=NULL,
        qa_notes=NULL, build_attempts=0, build_error=NULL, ok_to_send=0, updated_at=datetime('now') WHERE id=? AND status='approved'`,
      args: [note, id],
    },
    { sql: "INSERT INTO redesigns (business_id, note) VALUES (?, ?)", args: [id, note] },
    eventStmt(id, "redesign", `You sent it back for a redesign from ${from}: ${note}`),
  ]);
}

/** What notes tend to be about. A theme that comes back on two different businesses becomes a design rule. */
const THEMES: { key: string; re: RegExp; rule: string }[] = [
  { key: "photos", re: /\b(photos?|pictures?|images?|pics?|stock|blurry)\b/i, rule: "Photos are where samples get sent back. Use only sharp ones that show this exact business, trade or town, and none rather than a weak one." },
  { key: "colors", re: /\b(colou?rs?|palette|dark|bright|drab|dull|contrast|black|white|gr[ae]y|blue|red|green|yellow|orange|brown|purple|pink)\b/i, rule: "Color gets sent back. Take it from this business's own logo, sign or work, and check it still looks right on a phone in daylight." },
  { key: "type", re: /\b(fonts?|typeface|lettering|text (?:is|size|too)|hard to read|unreadable|too small|too big)\b/i, rule: "Type gets sent back. Pick a face that suits this trade and make every line easy to read at arm's length." },
  { key: "layout", re: /\b(layout|spacing|cramped|crowded|cluttered|busy|empty|blank|white ?space|align\w*|order|sections?|messy|too long|too short)\b/i, rule: "Layout gets sent back. Compose each screen on purpose: nothing crowded, no dead areas, and the order this customer needs." },
  { key: "sameness", re: /\b(generic|template|boring|plain|basic|same as|looks like (?:the|every|all)|cookie|bland|ai[- ]?(?:made|looking|generated)?)\b/i, rule: "Samples get sent back for looking ordinary. The first screen needs one bold idea that only this business could have." },
  { key: "words", re: /\b(words?|wording|copy|headlines?|says|tagline|sentence|cheesy|corny|tone)\b/i, rule: "Wording gets sent back. Plain, specific sentences about this business; no slogans." },
  { key: "facts", re: /\b(wrong|incorrect|not true|doesn'?t (?:do|sell|offer)|hours|menu|prices?|address|phone number|missing)\b/i, rule: "Facts get sent back. Check every service, hour, price and name against the research, and leave out what isn't confirmed." },
  { key: "phone", re: /\b(mobile|on (?:my|the|a) phone|scroll\w*|cut off|tap|buttons?)\b/i, rule: "The phone version gets sent back. Check every screen at 390 pixels: nothing cut off, buttons big and obvious." },
  { key: "motion", re: /\b(animations?|motion|moving|slow|laggy|jumpy|effects?)\b/i, rule: "Motion gets sent back. Keep it quick and small, and never let it hide or delay content." },
  { key: "polish", re: /\b(cheap|unprofessional|ugly|dated|old|outdated|amateur|sleek|modern|clean(?:er)?|premium)\b/i, rule: "Samples get sent back for not looking expensive enough. Fewer elements, better made: scale, space and alignment before decoration." },
];

export function themesOf(note: string) {
  return THEMES.filter((t) => t.re.test(note)).map((t) => t.key);
}

export type LoggedNote = { business_id: number; note: string };
/** Standing rules from notes that repeat. The builder and the quality check both get them, with the notes themselves. */
export function learnedRules(notes: LoggedNote[]): string[] {
  return THEMES.flatMap((t) => {
    const hits = notes.filter((n) => t.re.test(n.note));
    if (new Set(hits.map((h) => h.business_id)).size < 2) return [];
    const said = hits.slice(0, 3).map((h) => `"${h.note.replace(/\s+/g, " ").slice(0, 140)}"`).join("; ");
    return [`${t.rule} (Sent back ${hits.length} times, for example: ${said})`];
  });
}

export async function currentRules() {
  return learnedRules(await all<LoggedNote>("SELECT business_id, note FROM redesigns ORDER BY id DESC LIMIT 60"));
}
