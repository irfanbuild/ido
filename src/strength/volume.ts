// Working sets, volume and weeks. Pure: no clock, no zone. Dates are local calendar dates as the
// activity's startLocal says them ("2026-09-04T19:30:00"), never the phone's.
import { addDays } from "../garmin/data/dates.ts";
import type { StrengthSession, StrengthSet } from "../garmin/data/types.ts";

export const WORKING_SET_TYPE = "ACTIVE";
export const isWorking = (s: StrengthSet): boolean => s.setType === WORKING_SET_TYPE;

// Weight in kg times reps. A bodyweight set (null weight) adds 0; a set with null reps adds 0.
export function setVolume(s: StrengthSet): number {
  return (s.weightKg ?? 0) * (s.reps ?? 0);
}

export const sessionDate = (s: StrengthSession): string | null => s.activity.startLocal?.slice(0, 10) ?? null;

// The Monday of the week a date falls in.
export function mondayOf(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 Sunday
  return addDays(date, -((dow + 6) % 7));
}

export interface Week { start: string; end: string; full: boolean; volumeKg: number; sessions: number }

// Every Monday to Sunday week the range touches, in order, empty weeks included. Full means both the
// Monday and the Sunday are inside the range.
export function weeklyVolumes(sessions: StrengthSession[], range: { from: string; to: string }): Week[] {
  const weeks: Week[] = [];
  for (let start = mondayOf(range.from); start <= range.to; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    weeks.push({ start, end, full: start >= range.from && end <= range.to, volumeKg: 0, sessions: 0 });
  }
  for (const s of sessions) {
    const date = sessionDate(s);
    if (date === null || date < range.from || date > range.to) continue;
    const week = weeks.find((w) => w.start === mondayOf(date));
    if (!week) continue;
    week.sessions += 1;
    for (const set of s.sets) if (isWorking(set)) week.volumeKg += setVolume(set);
  }
  return weeks;
}
