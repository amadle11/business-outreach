import { nyDate } from "./clock";
import { one, run } from "./db";

/**
 * The most emails businesses may get in one day, New York time (Anthony, Dec 28 2026): it goes up in steps so Gmail
 * keeps trusting the address. First emails, follow ups and the Send button all share it, because lib/mail.ts takes a
 * place here before anything goes out. A step starts on its own date and the last one stays.
 */
export const STEPS = [
  { from: "2026-12-28", max: 10 },
  { from: "2027-01-05", max: 15 },
  { from: "2027-01-12", max: 20 },
] as const;

export const dailyLimit = (d = new Date()) => STEPS.filter((s) => s.from <= nyDate(d)).at(-1)?.max ?? 0;
export const nextStep = (d = new Date()) => STEPS.find((s) => s.from > nyDate(d)) ?? null;

/** Thrown instead of sending. Never a reason to try again the same day. */
export class DailyLimit extends Error {}
const UNREADABLE = "today's count of sent emails can't be read, so nothing is sent";
const usedUp = (max: number) => `today's limit of ${max} emails is used up`;

/** Places taken today. Throws when the count can't be read, so nobody mistakes that for zero. */
export async function usedToday(d = new Date()): Promise<number> {
  const r = await one<{ n: number }>("SELECT count(*) AS n FROM sends WHERE day=?", [nyDate(d)]);
  const n = Number(r?.n ?? NaN);
  if (!Number.isInteger(n)) throw new DailyLimit(UNREADABLE);
  return n;
}

/** Why no more can go out today, in plain words. Null while there is room. */
export async function limitReached(d = new Date()): Promise<string | null> {
  try {
    return (await usedToday(d)) >= dailyLimit(d) ? usedUp(dailyLimit(d)) : null;
  } catch {
    return UNREADABLE;
  }
}

/**
 * Takes one of today's places, or throws. Counting and taking are one database call, so two sends at the same moment
 * can't share the last place. A send that fails afterwards keeps its place: the email may have left anyway.
 */
export async function takePlace(d = new Date()): Promise<void> {
  const day = nyDate(d), max = dailyLimit(d);
  let took = 0;
  try {
    took = (await run("INSERT INTO sends (day) SELECT ? WHERE (SELECT count(*) FROM sends WHERE day=?) < ?", [day, day, max])).rowsAffected;
  } catch {
    throw new DailyLimit(UNREADABLE);
  }
  if (took !== 1) throw new DailyLimit(usedUp(max));
}
