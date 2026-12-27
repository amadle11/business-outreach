/**
 * The three kinds of work (Anthony, Dec 27 2026). Webapps and streamlining lead; websites are the easy way in.
 * A lead can fit more than one. They're saved in order, and the first one is what its email and link are about.
 */
export const TRACKS = [
  { key: "systems", name: "Systems", line: "Custom web apps that run the work: jobs, orders, invoices, reports.", demo: "/demo/systems/", batch: 2 },
  { key: "automations", name: "Automations", line: "Tools a business already uses, connected so the manual work does itself.", demo: "/demo/automations/", batch: 2 },
  { key: "sites", name: "Sites", line: "A new website, built as a sample first.", demo: null, batch: 1 },
] as const;
export type TrackKey = (typeof TRACKS)[number]["key"];

export const isTrack = (k: unknown): k is TrackKey => TRACKS.some((t) => t.key === k);
export function parseTracks(s: string | null | undefined): TrackKey[] {
  const got = [...new Set((s ?? "").split(",").map((x) => x.trim()))].filter(isTrack);
  return got.length ? got : ["sites"];
}
/** What this lead's email and link are about. */
export const leadTrack = (b: { tracks?: string | null }) => TRACKS.find((t) => t.key === parseTracks(b.tracks)[0])!;
/** SQL: only website leads get a site built. The other two show a finished demo, which costs nothing. */
export const IS_SITE = "tracks LIKE 'sites%'";

/** The kinds of business the second search lane finds, and which track to lead with. */
export function opsTracks(query: string): string {
  return /account|bookkeep|property|staffing|clinic|medical|dental|insurance|physical therapy|law|billing/i.test(query) ? "automations,systems" : "systems,automations";
}
