import { addDays } from "../../garmin/data/dates.ts";
import type { DailySummary } from "../../garmin/data/types.ts";

export const NOW = Date.parse("2026-12-02T12:00:00Z");
export const TODAY = "2026-12-02";
export const blank = (date: string): DailySummary => ({ date, steps: null, stepGoal: null, restingHeartRate: null, avgStress: null, bodyBatteryHigh: null, bodyBatteryLow: null, sleepSeconds: null, sleepScore: null, hrvLastNightAvg: null, hrvStatus: null,
  sleepStartUtc: null, sleepEndUtc: null, sleepStartLocal: null, sleepEndLocal: null, trainingReadiness: null, trainingReadinessLevel: null });

// `n` days ending the day before `end`, each built by `f(i)` with i from 0 (oldest).
export function days(end: string, n: number, f: (i: number) => Partial<DailySummary>): DailySummary[] {
  return Array.from({ length: n }, (_, i) => ({ ...blank(addDays(end, i - n)), ...f(i) }));
}
// A flat fortnight: every signal constant, so the minimum half-width decides the band.
export const FLAT: Partial<DailySummary> = { hrvLastNightAvg: 50, restingHeartRate: 55, sleepSeconds: 7 * 3600, bodyBatteryHigh: 80, avgStress: 30, steps: 8000, stepGoal: 9000 };
export const flatDays = (end: string, n = 14): DailySummary[] => days(end, n, () => FLAT);
