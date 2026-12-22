// New York time, for the brief and the send window.
export function nyParts(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { day: p.weekday as string, hour: Number(p.hour) % 24 };
}
export function isWeekday(d = new Date()) {
  return !["Sat", "Sun"].includes(nyParts(d).day);
}
/** Businesses are only emailed on weekdays, 9 AM to 5 PM. */
export function inSendWindow(d = new Date()) {
  const { hour } = nyParts(d);
  return isWeekday(d) && hour >= 9 && hour < 17;
}
