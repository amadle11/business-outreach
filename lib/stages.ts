// The pipeline every business moves through, left to right. Each stage groups one or more statuses.
export const STAGES = [
  { key: "recommended", label: "Recommended", statuses: ["new"], hint: "Found this week. Approve the ones worth pitching." },
  { key: "building", label: "Building", statuses: ["queued"], hint: "Their custom homepage is being researched and built." },
  { key: "ready", label: "Ready", statuses: ["approved"], hint: "Built and checked. Approve, redesign or skip each one, or approve all that passed." },
  { key: "reached", label: "Reached out", statuses: ["to_call", "contacted"], hint: "Emailed or on your call list." },
  { key: "replied", label: "Replied", statuses: ["replied", "talking"], hint: "They wrote back or you're talking." },
  { key: "won", label: "Won", statuses: ["won"], hint: "Paying customers." },
  { key: "closed", label: "Closed", statuses: ["lost", "opted_out", "removed"], hint: "Not interested, opted out, or removed." },
] as const;

export type StageKey = (typeof STAGES)[number]["key"];

export function stageOf(status: string): (typeof STAGES)[number] | null {
  return STAGES.find((s) => (s.statuses as readonly string[]).includes(status)) ?? null;
}

export function stageIndex(status: string) {
  const s = stageOf(status);
  return s ? STAGES.indexOf(s) : -1;
}
