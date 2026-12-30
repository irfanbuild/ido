// The detail screen's periods and the maths of picking a day on its chart. Pure; rules in docs/today.md.
export const PERIODS = [
  { id: "day", name: "Day", days: 1 },
  { id: "week", name: "Week", days: 7 },
  { id: "month", name: "4 Weeks", days: 28 },
  { id: "quarter", name: "3 Months", days: 90 },
] as const;
export type Period = (typeof PERIODS)[number];
export type PeriodId = Period["id"];

// The chart period `step` tabs away (1 is the next, longer one); null past either end. Day is not one: it
// is the day view, opened by its tab and never by a swipe.
export const periodAfter = (id: PeriodId, step: 1 | -1): Period | null => {
  const next = PERIODS[PERIODS.findIndex((p) => p.id === id) + step];
  return next && next.id !== "day" ? next : null;
};

// The day under `x` on a chart `width` wide with `count` equal columns; outside it, the first or last day.
export const indexAt = (x: number, width: number, count: number): number =>
  width <= 0 ? count - 1 : Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));

// A day without data cannot be picked: the closest one that has some, the later of two as close.
export function nearestWithData(values: (number | null)[], i: number): number {
  for (let d = 0; d < values.length; d++) {
    if (values[i + d] != null) return i + d;
    if (values[i - d] != null) return i - d;
  }
  return i;
}

// The next day with data from `i`, one way; `i` when there is none.
export function stepWithData(values: (number | null)[], i: number, step: 1 | -1): number {
  for (let at = i + step; at >= 0 && at < values.length; at += step) if (values[at] !== null) return at;
  return i;
}

export const SWIPE_MIN = 60; // sideways movement before a swipe counts
// Left is the next one (1), right the one before (-1); short or mostly vertical drags are nothing.
export const swipeStep = (dx: number, dy: number): 1 | -1 | 0 => (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < 2 * Math.abs(dy) ? 0 : dx < 0 ? 1 : -1);
