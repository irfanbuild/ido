// Everything the Progress screen and the live script show, from cached sessions and a date range.
import { addDays } from "../garmin/data/dates.ts";
import type { StrengthSession } from "../garmin/data/types.ts";
import { insight, liftReport, type Lift } from "./lifts.ts";
import { isUnlabelled, UNLABELLED } from "./names.ts";
import { isWorking, sessionDate, setVolume, weeklyVolumes, type Week } from "./volume.ts";

export const MIN_FULL_WEEKS = 3;
export type Headline = { kind: "notEnough"; text: string } | { kind: "doubled" | "up" | "steady" | "down"; percent: number; text: string };

// The weeks a comparison may use: full ones with a session. A week without one is no data, not zero.
export const comparable = (weeks: Week[]): Week[] => weeks.filter((w) => w.full && w.sessions > 0);

// last / first, from the first and the last comparable week.
export function headline(weeks: Week[]): Headline {
  const full = comparable(weeks);
  const first = full[0], last = full[full.length - 1];
  if (full.length < MIN_FULL_WEEKS || !first || !last || first.volumeKg <= 0) return { kind: "notEnough", text: "Not enough data" };
  const ratio = Math.round((last.volumeKg / first.volumeKg) * 1e9) / 1e9;
  if (ratio >= 2) return { kind: "doubled", percent: Math.round((ratio - 1) * 100), text: "Your weekly volume has doubled." };
  if (ratio >= 1.1) { const percent = Math.round((ratio - 1) * 100); return { kind: "up", percent, text: `Your weekly volume is up ${percent}%.` }; }
  if (ratio > 0.9) return { kind: "steady", percent: 0, text: "Your weekly volume has held steady." };
  const percent = Math.round((1 - ratio) * 100);
  return { kind: "down", percent, text: `Your weekly volume is down ${percent}%.` };
}

export interface Unlabelled { name: typeof UNLABELLED; sets: number; volumeKg: number }
export interface Progress {
  weeks: Week[]; headline: Headline; sessionCount: number; lifts: Lift[]; unlabelled: Unlabelled | null;
  insight: string | null; missingReps: number; fallbackKeys: string[];
}

export function summarize(all: StrengthSession[], range: { from: string; to: string }): Progress {
  const sessions = all.filter((s) => { const d = sessionDate(s); return d !== null && d >= range.from && d <= range.to; });
  const weeks = weeklyVolumes(sessions, range);
  const { lifts, fallbackKeys } = liftReport(sessions, all.filter((s) => { const d = sessionDate(s); return d !== null && d < range.from; }));
  const working = sessions.flatMap((s) => s.sets.filter(isWorking));
  const unlabelledSets = working.filter((s) => isUnlabelled(s.exerciseKey));
  return {
    weeks, headline: headline(weeks), sessionCount: sessions.length, lifts, insight: insight(lifts), fallbackKeys,
    missingReps: working.filter((s) => s.reps === null).length,
    unlabelled: unlabelledSets.length === 0 ? null : { name: UNLABELLED, sets: unlabelledSets.length, volumeKg: unlabelledSets.reduce((n, s) => n + setVolume(s), 0) },
  };
}

export const tonnes = (kg: number): string => (kg / 1000).toFixed(1);
// The chart in words, for screen readers and the headless check.
export function chartSummary(weeks: Week[]): string {
  return `Weekly volume in tonnes: ${weeks.map((w) => `${w.start} ${w.sessions === 0 ? "no data" : tonnes(w.volumeKg)}${w.full ? "" : " (part week)"}`).join(", ")}.`;
}

export type RangeChoice = "month" | "quarter";
export const RANGE_DAYS: Record<RangeChoice, number> = { month: 30, quarter: 90 };
// The last 30 or 90 local dates ending today.
export const rangeEnding = (today: string, choice: RangeChoice): { from: string; to: string } => ({ from: addDays(today, 1 - RANGE_DAYS[choice]), to: today });
