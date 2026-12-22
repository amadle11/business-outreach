/**
 * No two samples may look alike. Every built sample leaves a "print": its fonts, colors, photos, section order and
 * the shape of each section. A new sample is compared with every other print and fails if it's too close to one.
 */
export type Block = { kind: string; cols: number; media: number; tall: number; dark: boolean };
export type Print = {
  display: string;
  body: string;
  /** Page backgrounds by share of the page, biggest first. */
  grounds: { hex: string; share: number }[];
  /** The color of the main button. */
  accent: string | null;
  hero: { media: "none" | "left" | "right" | "behind" | "below"; align: string; size: number };
  blocks: Block[];
  photos: { url: string; hash: string | null }[];
  lines: string[];
};
export type Other = { id: number; name: string; print: Print };
export type Closeness = { name: string; layout: number; order: number; color: number; problems: string[] };

type Lab = [number, number, number];
export function lab(hex: string): Lab {
  const n = parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** How different two colors look. Under about 10 most people would call them the same color. */
export function colorGap(a: string, b: string) {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** Share of two sequences that appears in both, in the same order (0 to 1). */
export function sameOrder(a: string[], b: string[]) {
  if (!a.length || !b.length) return 0;
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) t[i][j] = a[i - 1] === b[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1]);
  return t[a.length][b.length] / Math.max(a.length, b.length);
}

export function photoKey(url: string) {
  return url.replace(/^https?:\/\//, "").replace(/[?#].*$/, "").replace(/-\d+x\d+(?=\.\w+$)/, "").toLowerCase();
}
export function hashGap(a: string, b: string) {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  for (; x; x &= x - 1n) n++;
  return n;
}
export const samePhoto = (a: Print["photos"][number], b: Print["photos"][number]) =>
  photoKey(a.url) === photoKey(b.url) || (!!a.hash && !!b.hash && hashGap(a.hash, b.hash) <= 5);

const shape = (b: Block) => `${b.cols}/${b.media}/${b.tall}/${b.dark ? "d" : "l"}`;
const font = (f: string) => f.toLowerCase().replace(/["']/g, "").trim();

/** Fonts and accents too close to one already used. Also run on the design brief, before anything is built. */
export function brandClash(p: { display: string; accent: string | null }, o: { display: string; accent: string | null }): string[] {
  const out: string[] = [];
  if (font(p.display) === font(o.display)) out.push(`same headline font (${p.display})`);
  if (p.accent && o.accent && colorGap(p.accent, o.accent) < 10) out.push(`nearly the same main color (${p.accent} and ${o.accent})`);
  return out;
}

export function compare(p: Print, o: Other): Closeness {
  const q = o.print;
  const problems = brandClash(p, q);
  const order = sameOrder(p.blocks.map((b) => b.kind), q.blocks.map((b) => b.kind));
  const shapes = sameOrder(p.blocks.map(shape), q.blocks.map(shape));
  const sameHero = p.hero.media === q.hero.media && p.hero.align === q.hero.align;
  const layout = Math.min(1, shapes * 0.8 + (sameHero ? 0.2 : 0));
  if (p.blocks.length >= 4 && order >= 0.75) problems.push(`same section order (${Math.round(order * 100)}% alike)`);
  if (layout >= 0.7) problems.push(`same layout (${Math.round(layout * 100)}% alike)`);

  // Colors: each ground of this sample against the closest ground of the other, weighted by how much page it covers.
  const total = p.grounds.reduce((n, g) => n + g.share, 0) || 1;
  const color = p.grounds.reduce((n, g) => n + (g.share / total) * Math.min(100, ...q.grounds.map((h) => colorGap(g.hex, h.hex))), 0);
  const accentGap = p.accent && q.accent ? colorGap(p.accent, q.accent) : 100;
  if (color < 6 && accentGap < 25) problems.push("color palette too close");

  const shared = p.photos.filter((a) => q.photos.some((b) => samePhoto(a, b))).length;
  if (shared) problems.push(`${shared} of the same photo${shared > 1 ? "s" : ""}`);
  const lines = p.lines.filter((l) => q.lines.includes(l));
  if (lines.length >= 2) problems.push(`repeats its wording ("${lines[0].slice(0, 70)}")`);
  return { name: o.name, layout, order, color, problems };
}

/** Compares a sample with every other one. `problems` is empty when it stands on its own. */
export function uniqueness(p: Print, others: Other[]): { problems: string[]; closest: Closeness | null } {
  const all = others.map((o) => compare(p, o));
  const closest = [...all].sort((a, b) => b.layout + b.order - (a.layout + a.order))[0] ?? null;
  return { problems: all.filter((c) => c.problems.length).map((c) => `looks like ${c.name}: ${c.problems.join(", ")}`), closest };
}
