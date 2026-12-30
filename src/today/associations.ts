// "What it came with": what a signal's lower or higher days had in common over the last 28 days. An
// association in the user's own history, never a cause. Pure; rules in docs/today.md, keep both in step.
import { addDays, eachDate } from "../garmin/data/dates.ts";
import type { DailySummary } from "../garmin/data/types.ts";
import { MIN_HALF_WIDTH, type SignalKey } from "./rules.ts";
import { fmtClock, fmtMinutes, fmtNumber } from "./words.ts";

export const ASSOCIATION_DAYS = 28;
export const MIN_GROUP_DAYS = 4; // days needed in each of the two groups
export const MAX_ASSOCIATIONS = 2;
export const LATE_BED_MINUTES = 20; // later than the usual bedtime by more than this
export const SHORT_SLEEP_MINUTES = MIN_HALF_WIDTH.sleep; // under the usual sleep by more than this
export const HIGH_STRESS_POINTS = MIN_HALF_WIDTH.stress; // above the usual stress by more than this
export const EXTRA_STEPS = 1000; // above the usual steps by more than this
export const STEPS_MIN_DIFFERENCE = 1000; // steps are never scored, so they get their own smallest difference

export type OutcomeKey = SignalKey | "steps";
export type FactorKey = "lateBed" | "shortSleep" | "highStress" | "strength" | "steps";
export interface Association { factor: FactorKey; direction: "lower" | "higher"; difference: number; text: string; influence: string | null }

const OUTCOMES: Record<OutcomeKey, { pick(d: DailySummary): number | null; bad: "lower" | "higher"; lower: string; higher: string }> = {
  hrv: { pick: (d) => d.hrvLastNightAvg, bad: "lower", lower: "lower HRV", higher: "higher HRV" },
  restingHeartRate: { pick: (d) => d.restingHeartRate, bad: "higher", lower: "a lower resting heart rate", higher: "a higher resting heart rate" },
  sleep: { pick: (d) => (d.sleepSeconds === null ? null : d.sleepSeconds / 60), bad: "lower", lower: "shorter nights", higher: "longer nights" },
  bodyBattery: { pick: (d) => d.bodyBatteryHigh, bad: "lower", lower: "a lower Body Battery", higher: "a higher Body Battery" },
  stress: { pick: (d) => d.avgStress, bad: "higher", lower: "lower stress", higher: "higher stress" },
  steps: { pick: (d) => d.steps, bad: "lower", lower: "fewer steps", higher: "more steps" },
};

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
// Minutes after noon, so 11:50 pm and 12:10 am are twenty minutes apart.
const bedMinutes = (d: DailySummary | undefined): number | null => {
  const m = /T(\d{2}):(\d{2})/.exec(d?.sleepStartLocal ?? "");
  return m ? (Number(m[1]) * 60 + Number(m[2]) + 720) % 1440 : null;
};

interface Factor {
  key: FactorKey;
  not?: OutcomeKey; // the outcome it would only restate
  has(day: string): boolean | null; // null: unknown for this day, the day is left out
  phrase: string;
  influence(direction: "worse" | "better"): string | null;
}

function factors(key: OutcomeKey, days: Map<string, DailySummary>, window: string[], strengthDays: ReadonlySet<string>, bedtime: number | null, today: string | null): Factor[] {
  const usual = (pick: (d: DailySummary | undefined) => number | null, from = window): number | null =>
    median(from.flatMap((day) => { const v = pick(days.get(day)); return v === null ? [] : [v]; }));
  const full = window.filter((day) => day !== today); // stress and steps of a running day are part numbers
  const list: Factor[] = [];
  const over = (value: number | null, limit: number): boolean | null => (value === null ? null : value > limit);

  const bed = usual(bedMinutes);
  if (bed !== null) {
    const limit = Math.round(bed + LATE_BED_MINUTES);
    // The advice never names a time later than the one the pattern calls late.
    const advised = bedtime === null ? Math.round(bed / 5) * 5 : (bedtime + 720) % 1440;
    list.push({ key: "lateBed", has: (day) => over(bedMinutes(days.get(day)), limit), phrase: `a bedtime past ${fmtClock((limit + 720) % 1440)}`,
      influence: (d) => (d === "worse" ? `Try being in bed by ${fmtClock((Math.floor(Math.min(advised, limit) / 5) * 5 + 720) % 1440)}${advised > limit ? "" : ", your usual bedtime"}.` : null) });
  }
  const sleep = usual((d) => (d?.sleepSeconds == null ? null : d.sleepSeconds / 60));
  if (sleep !== null) {
    const limit = Math.round(sleep - SHORT_SLEEP_MINUTES);
    list.push({ key: "shortSleep", not: "sleep", has: (day) => { const s = days.get(day)?.sleepSeconds; return s == null ? null : s / 60 < limit; }, phrase: `a night under ${fmtMinutes(limit)}`,
      influence: (d) => (d === "worse" ? "An earlier night is worth trying." : null) });
  }
  const stress = usual((d) => d?.avgStress ?? null, full);
  if (stress !== null) {
    list.push({ key: "highStress", not: "stress", has: (day) => over(days.get(addDays(day, -1))?.avgStress ?? null, stress + HIGH_STRESS_POINTS), phrase: "a higher stress day",
      influence: (d) => (key !== "steps" && d === "worse" ? "After a busy day, a quiet evening is worth trying." : null) });
  }
  list.push({ key: "strength", has: (day) => (days.has(addDays(day, -1)) ? strengthDays.has(addDays(day, -1)) : null), phrase: "a strength session",
    // Nothing for steps: easing off after a session would push towards fewer steps.
    influence: (d) => (key === "steps" ? null : d === "worse" ? "After a strength session, an easier day is worth trying." : "Keeping strength sessions in your week is worth trying.") });
  const steps = usual((d) => d?.steps ?? null, full);
  if (steps !== null) {
    const limit = Math.round((steps + EXTRA_STEPS) / 100) * 100;
    list.push({ key: "steps", not: "steps", has: (day) => over(days.get(addDays(day, -1))?.steps ?? null, limit), phrase: `more than ${fmtNumber(limit)} steps`,
      influence: (d) => (d === "worse" ? "After a big day on your feet, an easier one is worth trying." : "A few more steps in your day is worth trying.") });
  }
  return list;
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

// The strongest MAX_ASSOCIATIONS over the ASSOCIATION_DAYS ending on `end`. `strengthDays`: the local
// dates with a strength session. `bedtime`: the usual bedtime Home shows, in minutes after midnight, so the
// advice names the same time unless that is later than the late limit. `today`: the running day, left out of the
// stress and steps medians.
export function associationsFor(key: OutcomeKey, summaries: DailySummary[], strengthDays: ReadonlySet<string>, end: string, bedtime: number | null = null, today: string | null = null): Association[] {
  const outcome = OUTCOMES[key];
  const minimum = key === "steps" ? STEPS_MIN_DIFFERENCE : MIN_HALF_WIDTH[key];
  const days = new Map(summaries.map((s) => [s.date, s]));
  const window = eachDate(addDays(end, 1 - ASSOCIATION_DAYS), end);
  const found = factors(key, days, window, strengthDays, bedtime, today).filter((f) => f.not !== key).flatMap((f): Association[] => {
    const withIt: number[] = [];
    const without: number[] = [];
    for (const day of window) {
      const s = days.get(day);
      const value = s ? outcome.pick(s) : null;
      const has = value === null ? null : f.has(day);
      if (value !== null && has !== null) (has ? withIt : without).push(value);
    }
    if (withIt.length < MIN_GROUP_DAYS || without.length < MIN_GROUP_DAYS) return [];
    const difference = mean(withIt) - mean(without);
    if (Math.abs(difference) < minimum) return [];
    const direction = difference < 0 ? "lower" : "higher";
    return [{ factor: f.key, direction, difference, text: `Days after ${f.phrase} came with ${outcome[direction]}.`, influence: f.influence(direction === outcome.bad ? "worse" : "better") }];
  }).sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference));
  // A late bedtime and a short night are mostly the same night: say it once, with the stronger one.
  const night = found.find((a) => a.factor === "lateBed" || a.factor === "shortSleep");
  return found.filter((a) => a === night || (a.factor !== "lateBed" && a.factor !== "shortSleep")).slice(0, MAX_ASSOCIATIONS);
}

// What `day` itself came after: the factors above that applied to it, measured against the ASSOCIATION_DAYS
// ending on it. A late bedtime and a short night are mostly the same night, so only the first is said.
export function factorsOn(key: OutcomeKey, summaries: DailySummary[], strengthDays: ReadonlySet<string>, day: string, bedtime: number | null = null, today: string | null = null): string[] {
  const days = new Map(summaries.map((s) => [s.date, s]));
  const window = eachDate(addDays(day, 1 - ASSOCIATION_DAYS), day);
  const found = factors(key, days, window, strengthDays, bedtime, today).filter((f) => f.not !== key && f.has(day) === true);
  return found.filter((f) => f.key !== "shortSleep" || !found.some((x) => x.key === "lateBed")).map((f) => f.phrase);
}
