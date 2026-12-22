/** Words that could sit on any business's site. One is a slip; two or more means the copy wasn't written for them. */
const GENERIC = [
  /\bwelcome to our (?:website|site)\b/i, /\blook no further\b/i, /\bone[- ]stop shop\b/i, /\bfor all (?:of )?your [\w ]{2,30} needs\b/i,
  /\bwe pride ourselves\b/i, /\byour (?:trusted|local|go-to) (?:partner|experts?|professionals?)\b/i, /\bcommitted to (?:excellence|quality)\b/i,
  /\b(?:quality|exceptional|unparalleled|top-notch|best-in-class) (?:service|workmanship|customer service)\b/i, /\bcustomer satisfaction is our\b/i,
  /\bwhere quality meets\b/i, /\btake (?:it|things|your \w+) to the next level\b/i, /\bnestled in the heart\b/i, /\bpassionate team\b/i,
  /\bmore than just an? \w+\b/i, /\bexperience the difference\b/i, /\bwe(?:'ve| have) got you covered\b/i, /\bconsider it handled\b/i,
  /\blocal help from people who pick up\b/i, /\bproudly serving\b/i, /\bno job (?:is )?too (?:big|small)\b/i, /\belevate your\b/i,
];
const PLACEHOLDER = /lorem ipsum|\[(?:insert|your|business|phone|name|address)[^\]]*\]|\bplaceholder\b|\bcoming soon\b|\bTBD\b|your (?:logo|text|image) here|john doe|555-01\d\d|\{\{|undefined|\bNaN\b/i;

const digits = (s: string) => s.replace(/\D/g, "").slice(-10);

/** Plain reasons the words on a sample aren't good enough. `text` is the visible text. */
export function copyProblems(text: string, b: { name: string; city: string | null; phone: string | null }): string[] {
  const out: string[] = [];
  const ph = text.match(PLACEHOLDER);
  if (ph) out.push(`placeholder text on the page ("${ph[0]}")`);
  // The business's own name may contain such words.
  const body = text.split(b.name).join(" ");
  const hits = GENERIC.map((re) => body.match(re)?.[0]).filter(Boolean) as string[];
  if (hits.length >= 2) out.push(`generic copy that fits any business (${hits.slice(0, 3).map((h) => `"${h}"`).join(", ")})`);
  const flat = text.toLowerCase().replace(/[’‘]/g, "'");
  const words = b.name.toLowerCase().replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !/^(llc|inc|the|and)$/.test(w));
  const said = words.filter((w) => flat.includes(w)).length;
  if (words.length && said < Math.ceil(words.length / 2)) out.push("doesn't call the business by its name");
  if (b.city && !flat.includes(b.city.toLowerCase())) out.push(`never mentions ${b.city}`);
  if (b.phone && !text.replace(/\D/g, "").includes(digits(b.phone))) out.push("their phone number is missing or wrong");
  return out;
}
