// Weekly streak rules. Pure: the date "today" is passed in (a local calendar date, read from the
// caller's clock), sessions are placed by their own local start time through 005's week helpers.
import { addDays } from "../garmin/data/dates.ts";
import type { StrengthSession } from "../garmin/data/types.ts";
import { mondayOf, sessionDate, weeklyVolumes, type Week } from "../strength/index.ts";

export const WEEKLY_TARGET = 3;

export const sessionsUpTo = (all: StrengthSession[], today: string): StrengthSession[] => {
  return all.filter((s) => { const d = sessionDate(s); return d !== null && d <= today; });
};

export const firstSessionDate = (sessions: StrengthSession[]): string | null =>
  sessions.reduce<string | null>((min, s) => { const d = sessionDate(s); return d !== null && (min === null || d < min) ? d : min; }, null);

// Every week from the first session's week to the week of `today` (the last entry, in progress), empty weeks included.
export function weeksUpTo(all: StrengthSession[], today: string): Week[] {
  const sessions = sessionsUpTo(all, today);
  const first = firstSessionDate(sessions);
  if (first === null) return [];
  return weeklyVolumes(sessions, { from: first, to: today });
}

export const hit = (w: Week): boolean => w.sessions >= WEEKLY_TARGET;

export interface Streak { streak: number; currentWeek: Week; currentHit: boolean; completed: Week[] }

export function streakAt(all: StrengthSession[], today: string): Streak {
  const weeks = weeksUpTo(all, today);
  const start = mondayOf(today);
  const currentWeek = weeks.find((w) => w.start === start) ?? { start, end: addDays(start, 6), full: false, volumeKg: 0, sessions: 0 };
  const completed = weeks.filter((w) => w.start < start);
  let streak = 0;
  for (let i = completed.length - 1; i >= 0 && hit(completed[i]!); i--) streak++;
  const currentHit = hit(currentWeek);
  return { streak: streak + (currentHit ? 1 : 0), currentWeek, currentHit, completed };
}

// The last `n` weeks ending with the week of `today`, oldest first. Weeks before the first session count 0 sessions.
export function lastWeeks(all: StrengthSession[], today: string, n: number): Week[] {
  const sessions = sessionsUpTo(all, today);
  const from = addDays(mondayOf(today), -7 * (n - 1));
  return weeklyVolumes(sessions, { from, to: today });
}
