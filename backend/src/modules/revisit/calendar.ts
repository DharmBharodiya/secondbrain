export const DAY_MS = 86400000;

/** Calendar dates are YYYY-MM-DD strings, which sort in date order. */
export function isTimeZone(value: string) {
  // Offsets such as "+05:30" also format, but they are not IANA names and ignore daylight saving.
  if (!/^[A-Za-z]/.test(value)) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }); return true; } catch { return false; }
}
/** Turns moments into the calendar date they fall on for the user. An unknown zone counts as UTC. */
export function localCalendar(timeZone: string | null | undefined) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone && isTimeZone(timeZone) ? timeZone : "UTC", calendar: "gregory", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit",
  });
  return (at: Date) => {
    const parts = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
}
export type LocalCalendar = ReturnType<typeof localCalendar>;

const atMidnightUtc = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const daysBetween = (from: string, to: string) => Math.round((atMidnightUtc(to) - atMidnightUtc(from)) / DAY_MS);
export const addDays = (date: string, days: number) => new Date(atMidnightUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
/** Ends on the last day of a shorter month: 31 August plus six months is 28 or 29 February. */
export function addMonths(date: string, months: number) {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const lastOfMonth = new Date(Date.UTC(year, month + months, 0));
  lastOfMonth.setUTCDate(Math.min(day, lastOfMonth.getUTCDate()));
  return lastOfMonth.toISOString().slice(0, 10);
}

/** The first moment of the user's next day. Searches rather than calculates, so clock changes need no special case. */
export function nextDayStart(now: Date, toLocalDate: LocalCalendar) {
  const today = toLocalDate(now), minute = 60000;
  let before = Math.floor(now.getTime() / minute), after = before + 49 * 60;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (toLocalDate(new Date(middle * minute)) > today) after = middle; else before = middle;
  }
  return new Date(after * minute);
}
