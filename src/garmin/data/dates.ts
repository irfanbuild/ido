// Calendar dates as "YYYY-MM-DD" strings. "What day is it now" is localDateOf, the phone's local date.
// Arithmetic between date strings goes through UTC midnight, so no time zone can shift a plain date.
const DAY_MS = 86_400_000;
export const isDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
// The phone's local calendar date of a clock reading. Garmin's calendar dates are in the user's zone.
export function localDateOf(ms: number): string {
  const d = new Date(ms);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
// The UTC date of an instant. Only for date string arithmetic and UTC fields, never for "today".
export const utcDateOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const addDays = (date: string, n: number): string => utcDateOf(Date.parse(date) + n * DAY_MS);
export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
