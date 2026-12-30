// The Today rules: which day to show, each signal against the user's own normal, one verdict.
// Pure: no React, no storage, no clock (the caller passes `nowMs`). Rules in docs/today.md; keep both in step.
import { addDays, localDateOf, eachDate } from "../garmin/data/dates.ts";
import type { DailySummary } from "../garmin/data/types.ts";

export const BASELINE_DAYS = 14; // the days before the day a card shows
export const MIN_BASELINE_DAYS = 7; // days with data needed for a signal to have a baseline
export const BAND_SD = 1.5; // half-width of the normal band, in sample standard deviations
export const MIN_SCORED_SIGNALS = 3; // fewer signals with a baseline: no verdict
export const RECOVERY_LOW_OFF = 3; // this many off, or more: "Recovery low"

export type SignalKey = "hrv" | "restingHeartRate" | "sleep" | "bodyBattery" | "stress";
// Minimum half-width of the band, in the signal's own unit (ms, bpm, minutes of sleep, points, points).
export const MIN_HALF_WIDTH: Record<SignalKey, number> = { hrv: 2, restingHeartRate: 2, sleep: 20, bodyBattery: 5, stress: 3 };

export interface SignalDef { key: SignalKey; name: string; bad: "low" | "high"; partDay: boolean; pick(d: DailySummary): number | null }
// Fixed order: it is the order signals are named in the verdict.
export const SIGNALS: readonly SignalDef[] = [
  { key: "hrv", name: "HRV", bad: "low", partDay: false, pick: (d) => d.hrvLastNightAvg },
  { key: "restingHeartRate", name: "resting heart rate", bad: "high", partDay: false, pick: (d) => d.restingHeartRate },
  { key: "sleep", name: "sleep", bad: "low", partDay: false, pick: (d) => (d.sleepSeconds === null ? null : Math.round(d.sleepSeconds / 60)) },
  // Body Battery peak and average stress are part-day numbers while the day runs.
  { key: "bodyBattery", name: "Body Battery", bad: "low", partDay: true, pick: (d) => d.bodyBatteryHigh },
  { key: "stress", name: "stress", bad: "high", partDay: true, pick: (d) => d.avgStress },
];

export interface Band { mean: number; sd: number; days: number; low: number; high: number }
// off: beyond the band edge in the bad direction. better: beyond it in the good direction (never counts).
export type SignalStatus = "off" | "in" | "better" | "missing" | "no-baseline";
export interface SignalResult {
  key: SignalKey;
  name: string;
  day: string; // the day this value is from
  fromYesterday: boolean; // a part-day signal taken from the last complete day because the shown day is today
  value: number | null;
  band: Band | null;
  status: SignalStatus;
  delta: number; // value minus the nearest band edge when outside it, else 0
}

export type VerdictKind = "insufficient" | "clear" | "steady" | "low";
export interface Verdict { kind: VerdictKind; headline: string; line: string; off: SignalKey[]; scored: number }

export interface StepsResult { value: number | null; goal: number | null; average: number | null }
export interface TodayView {
  today: string;
  shown: string;
  label: string | null; // null when the shown day is today
  signals: SignalResult[];
  verdict: Verdict;
  steps: StepsResult;
  hrvStatus: string | null;
  sleepScore: number | null;
}

export function meanSd(xs: number[]): { mean: number; sd: number } {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  if (xs.length < 2) return { mean, sd: 0 };
  return { mean, sd: Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1)) };
}

// Edges in the units they are shown in (whole numbers, whole minutes of sleep), so what is judged is what is
// read: a value on a shown edge is inside, and a gap is counted from that edge.
export const wholeBand = <T extends { low: number; high: number }>(band: T): T => ({ ...band, low: Math.round(band.low), high: Math.round(band.high) });

// The band from the BASELINE_DAYS before `day`, days with data only; null under MIN_BASELINE_DAYS days.
export function bandFor(key: SignalKey, values: number[]): Band | null {
  if (values.length < MIN_BASELINE_DAYS) return null;
  const { mean, sd } = meanSd(values);
  const half = Math.max(BAND_SD * sd, MIN_HALF_WIDTH[key]);
  return wholeBand({ mean, sd, days: values.length, low: mean - half, high: mean + half });
}

export const byDate = (summaries: DailySummary[]): Map<string, DailySummary> => new Map(summaries.map((s) => [s.date, s]));
const baselineValues = (days: Map<string, DailySummary>, day: string, pick: (d: DailySummary) => number | null): number[] =>
  eachDate(addDays(day, -BASELINE_DAYS), addDays(day, -1)).flatMap((d) => { const s = days.get(d); const v = s ? pick(s) : null; return v === null ? [] : [v]; });

export function judge(def: SignalDef, value: number | null, band: Band | null): { status: SignalStatus; delta: number } {
  if (value === null) return { status: "missing", delta: 0 };
  if (band === null) return { status: "no-baseline", delta: 0 };
  const delta = value < band.low ? value - band.low : value > band.high ? value - band.high : 0;
  if (delta === 0) return { status: "in", delta };
  return { status: (delta < 0) === (def.bad === "low") ? "off" : "better", delta };
}

// One signal on any day against its usual of the days before it. Home, the detail's chart (a band that moves
// day by day) and the day view all judge a day through this.
export function resultOn(def: SignalDef, days: Map<string, DailySummary>, day: string): SignalResult {
  const found = days.get(day);
  const value = found ? def.pick(found) : null;
  const band = bandFor(def.key, baselineValues(days, day, def.pick));
  return { key: def.key, name: def.name, day, fromYesterday: false, value, band, ...judge(def, value, band) };
}

// The 14-day average of the steps before `day`; null under MIN_BASELINE_DAYS days.
export function stepsAverage(days: Map<string, DailySummary>, day: string): number | null {
  const values = baselineValues(days, day, (d) => d.steps);
  return values.length < MIN_BASELINE_DAYS ? null : Math.round(meanSd(values).mean);
}

export function verdictFor(results: SignalResult[]): Verdict {
  const scored = results.filter((r) => r.band !== null && r.value !== null);
  const off = scored.filter((r) => r.status === "off");
  const names = off.map((r) => r.name);
  const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
  const base = { off: off.map((r) => r.key), scored: scored.length };
  if (scored.length < MIN_SCORED_SIGNALS) return { ...base, kind: "insufficient", headline: "Not enough history yet", line: "iDo needs about a week of data to learn what is normal for you." };
  const inRange = `${scored.length - off.length} of ${scored.length} signals are in your normal range.`;
  if (off.length === 0) return { ...base, kind: "clear", headline: "All clear. Everything is in your normal.", line: inRange };
  if (off.length < RECOVERY_LOW_OFF) {
    const who = names.length === 1 ? `${cap(names[0]!)} is` : `${cap(names[0]!)} and ${names[1]!} are`;
    return { ...base, kind: "steady", headline: `Mostly steady. ${who} off your normal.`, line: `${inRange} One or two off is common and usually settles.` };
  }
  return { ...base, kind: "low", headline: "Recovery low. Keep tomorrow light.", line: `${off.length} of ${scored.length} signals are off your normal: ${names.join(", ")}. Easy movement and an early night help.` };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function formatDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]!} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]!}`;
}

// The view for the day `nowMs` falls in (the phone's local date, like the sync). Null when no cached day has HRV and sleep.
export function evaluateToday(summaries: DailySummary[], nowMs: number): TodayView | null {
  const today = localDateOf(nowMs);
  const days = byDate(summaries);
  const shown = summaries.filter((s) => s.date <= today && s.hrvLastNightAvg !== null && s.sleepSeconds !== null).map((s) => s.date).sort().at(-1);
  if (shown === undefined) return null;
  const yesterday = addDays(today, -1);
  const label = shown === today ? null : shown === yesterday ? "Yesterday's data" : `Data from ${formatDay(shown)}`;
  const signals = SIGNALS.map((def): SignalResult => {
    const fromYesterday = def.partDay && shown === today;
    return { ...resultOn(def, days, fromYesterday ? yesterday : shown), fromYesterday };
  });
  const stepsDay = days.get(shown)!;
  return {
    today, shown, label, signals, verdict: verdictFor(signals),
    steps: { value: stepsDay.steps, goal: stepsDay.stepGoal, average: stepsAverage(days, shown) },
    hrvStatus: stepsDay.hrvStatus, sleepScore: stepsDay.sleepScore,
  };
}
