// What to say while the first sync is still filling in older days: a card that needs more days than are in
// says when it will be ready, and shows its own content once they are. Pure; rules in docs/today.md.
import { ASSOCIATION_DAYS } from "./associations.ts";
import { MIN_BASELINE_DAYS, type SignalKey } from "./rules.ts";

// Days loaded, today included, that each thing needs.
export const BASELINE_READY_DAYS = MIN_BASELINE_DAYS + 1; // a usual for a value from today
export const TREND_READY_DAYS = ASSOCIATION_DAYS + 1; // the 4 week chart
export const PATTERN_READY_DAYS = ASSOCIATION_DAYS + 2; // "days after X came with Y" looks a day further back
export const ALL_HISTORY = Number.POSITIVE_INFINITY; // streaks and badges count back to the first session
// Body Battery and stress show yesterday's value while today builds, so their usual needs one more day.
export const signalReadyDays = (key: SignalKey): number => BASELINE_READY_DAYS + (key === "bodyBattery" || key === "stress" ? 1 : 0);

export interface Filling { done: number; total: number }

// While the history fills in, the session and the screens read the cache again every REREAD_EVERY days.
export const REREAD_EVERY = 5;
export const rereadStep = (filling: Filling | undefined): number | undefined => (filling ? Math.floor(filling.done / REREAD_EVERY) : undefined);

// Progress and Badges while the history fills in: what is loaded, and when the rest is.
export function soFarText(sessions: number, filling: Filling, need: number): string {
  return `${sessions === 0 ? "No" : sessions} ${sessions === 1 ? "session" : "sessions"} so far, full view at ${Math.min(need, filling.total)} days`;
}

// Null when there is nothing to wait for: the history is in, or enough of it already is.
export function learningText(filling: Filling | undefined, need: number): string | null {
  if (!filling) return null;
  const days = Math.min(need, filling.total);
  return filling.done < days ? `Learning your patterns, ready at ${days} days` : null;
}
