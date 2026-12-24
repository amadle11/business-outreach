// New York time, for the brief and the send window.
export function nyParts(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { day: p.weekday as string, hour: Number(p.hour) % 24 };
}
export function isWeekday(d = new Date()) {
  return !["Sat", "Sun"].includes(nyParts(d).day);
}
/** Today's date in New York, as YYYY-MM-DD. */
export function nyDate(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
}

/** Holiday hold (Anthony, Dec 24 2026): no outreach of any kind before this day. The first Monday brief before it is Jan 4. */
export const FIRST_SEND = "2027-01-05";
export function onHold(d = new Date()) {
  return nyDate(d) < FIRST_SEND;
}
export const HOLD_REASON = "holiday hold: nothing goes out before Tuesday, January 5";

/** Businesses are only emailed on weekdays, 9 AM to 5 PM, and never during the holiday hold. */
export function inSendWindow(d = new Date()) {
  const { hour } = nyParts(d);
  return !onHold(d) && isWeekday(d) && hour >= 9 && hour < 17;
}
/** When something approved now goes out, to finish a sentence like "It goes out ...". */
export function whenItSends(d = new Date()) {
  if (onHold(d)) return "from Tuesday, January 5 at 9 AM (nothing is sent over the holidays)";
  return inSendWindow(d) ? "within the hour" : "the next weekday, starting at 9 AM";
}

/** The brief goes out once a week, on Mondays between 7 AM and 9 PM New York time. */
export function isBriefDay(d = new Date()) {
  return nyParts(d).day === "Mon";
}
/** Never in the middle of the night (a late run once sent it at 1 AM). */
export function inBriefWindow(d = new Date()) {
  const { hour } = nyParts(d);
  return hour >= 7 && hour < 21;
}
