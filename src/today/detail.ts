// Everything a signal detail screen says about one day: the value against the usual of that day, the 90 days
// behind the chart (each against the usual of its own day) and the associations. Pure; rules in docs/today.md.
import { addDays, eachDate } from "../garmin/data/dates.ts";
import type { DailySummary } from "../garmin/data/types.ts";
import { associationsFor, factorsOn, type Association, type OutcomeKey } from "./associations.ts";
import { usualBedtime } from "./focus.ts";
import { byDate, evaluateToday, formatDay, MIN_HALF_WIDTH, resultOn, SIGNALS, stepsAverage, type SignalKey, type SignalResult, type TodayView } from "./rules.ts";
import { sleepScoreOn } from "./rings.ts";
import { levelFor, levelOf, type Level } from "./status.ts";
import { clockOf, deltaText, fmtMinutes, fmtNumber, reasonText, shortDeltaText, STILL_BUILDING, stepsShortText, stepsText, UNIT, valueText, verdictText } from "./words.ts";

export const HISTORY_DAYS = 90; // the longest period, "3 Months"
export const DETAIL_KEYS = ["sleep", "charge", "stress", "hrv", "rhr", "steps", "readiness"] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];
export const isDetailKey = (x: unknown): x is DetailKey => (DETAIL_KEYS as readonly unknown[]).includes(x);

// Training Readiness is Garmin's own number: no usual, no associations.
const OUTCOME: Record<Exclude<DetailKey, "readiness">, OutcomeKey> = { sleep: "sleep", charge: "bodyBattery", stress: "stress", hrv: "hrv", rhr: "restingHeartRate", steps: "steps" };
export const DETAIL_TITLE: Record<DetailKey, string> = { sleep: "Sleep", charge: "Body Battery", stress: "Stress", hrv: "HRV status", rhr: "Resting heart rate", steps: "Steps", readiness: "Training Readiness" };
export const detailKeyOf = (signal: SignalKey): DetailKey => DETAIL_KEYS.find((k) => k !== "readiness" && OUTCOME[k] === signal)!;

// The signal furthest off its usual, measured in minimum half-widths so the units compare; HRV when none is.
export function mostOff(view: TodayView | null): DetailKey {
  const off = (view?.signals ?? []).filter((r) => r.status === "off");
  const far = (r: (typeof off)[number]): number => Math.abs(r.delta) / MIN_HALF_WIDTH[r.key];
  const worst = off.sort((a, b) => far(b) - far(a))[0];
  return worst ? detailKeyOf(worst.key) : "hrv";
}

export interface Point { date: string; value: number | null }
// A day of the chart: its value, the usual of that day (steps: an average) and its status.
export interface DayPoint extends Point { band: { low: number; high: number } | null; average: number | null; level: Level }
export interface Detail {
  key: DetailKey;
  title: string;
  day: string; // the day everything below is about: the picked one, else `latest`
  latest: string; // the last day of the chart
  label: string | null; // "Yesterday's data" and the like, on the latest day only
  value: number | null;
  valueText: string;
  unit: string;
  delta: string; // the whole verdict in one line: the gap and the typical range (spoken with the chart)
  verdict: string; // the header's line 2: the gap alone, "26 min above your usual"
  range: string; // the header's line 3, muted: "Usual range 6h 36m–7h 54m"
  reason: string; // one short line under it, or nothing
  level: Level;
  notes: string[]; // the rest of what changed
  band: { low: number; high: number } | null;
  average: number | null; // steps only: they have an average, never a band
  points: DayPoint[]; // HISTORY_DAYS days ending on `latest`
  followed: string | null; // what the day itself came after
  associations: Association[]; // over the weeks ending on `day`
  influence: string | null;
}

export const fmtValue = (key: DetailKey, n: number): string => (key === "sleep" ? fmtMinutes(n) : fmtNumber(n));

const listed = (words: string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)!}`);
const sentence = (text: string): string => text.charAt(0) + text.slice(1).toLowerCase().replace(/_/g, " ");

// What one load of the cache gives a detail screen, whatever day is picked: the chart's days, and the
// patterns of each day once it has been asked for. Computed once, so picking a day stays cheap.
export interface Series {
  key: DetailKey;
  summaries: DailySummary[];
  strengthDays: ReadonlySet<string>;
  view: TodayView;
  latest: string;
  points: DayPoint[];
  days: Map<string, DailySummary>;
  patterns: Map<string, { associations: Association[]; followed: string | null }>;
}

// Null when the cache has no day with sleep and HRV to show.
export function seriesFor(key: DetailKey, summaries: DailySummary[], strengthDays: ReadonlySet<string>, nowMs: number): Series | null {
  const view = evaluateToday(summaries, nowMs);
  if (view === null) return null;
  const outcome = key === "readiness" ? null : OUTCOME[key];
  const def = SIGNALS.find((d) => d.key === outcome);
  const latest = view.signals.find((r) => r.key === outcome)?.day ?? view.shown;
  const days = byDate(summaries);
  const points = eachDate(addDays(latest, 1 - HISTORY_DAYS), latest).map((date): DayPoint => {
    if (def) {
      const r = resultOn(def, days, date);
      return { date, value: r.value, band: r.band && { low: r.band.low, high: r.band.high }, average: null, level: levelOf(r) };
    }
    const found = days.get(date);
    if (key === "steps") return { date, value: found?.steps ?? null, band: null, average: stepsAverage(days, date), level: "neutral" };
    return { date, value: found?.trainingReadiness ?? null, band: null, average: null, level: "neutral" };
  });
  return { key, summaries, strengthDays, view, latest, points, days, patterns: new Map() };
}

function patternsOn({ key, summaries, strengthDays, view, patterns }: Series, day: string, known: boolean): { associations: Association[]; followed: string | null } {
  let found = patterns.get(day);
  if (found) return found;
  const outcome = key === "readiness" ? null : OUTCOME[key];
  // Steps of a running day are not comparable, so the pattern stops at the day before.
  const end = key === "steps" && day === view.today ? addDays(day, -1) : day;
  const bedtime = usualBedtime(summaries, view.shown);
  const associations = outcome === null ? [] : associationsFor(outcome, summaries, strengthDays, end, bedtime, view.today);
  const after = outcome === null || !known ? [] : factorsOn(outcome, summaries, strengthDays, day, bedtime, view.today);
  found = { associations, followed: after.length === 0 ? null : `${formatDay(day)} came after ${listed(after)}.` };
  patterns.set(day, found);
  return found;
}

// Everything the screen says about one day. `on` is the picked day; one outside the chart falls back to the
// latest.
export function detailOn(series: Series, on: string | null = null): Detail {
  const { key, summaries, view, latest, points, days } = series;
  const def = key === "readiness" ? undefined : SIGNALS.find((d) => d.key === OUTCOME[key]);
  const signal = def && view.signals.find((r) => r.key === def.key);
  const point = points.find((p) => p.date === on) ?? points.at(-1)!;
  const day = point.date;
  const past = day !== latest;
  const found = days.get(day);
  const { associations, followed } = patternsOn(series, day, point.value !== null);
  const base = {
    key, title: DETAIL_TITLE[key], day, latest, label: past ? null : view.label, points, associations, followed,
    influence: associations.find((a) => a.influence !== null)?.influence ?? null,
    level: point.level, band: point.band, average: point.average,
  };
  const value = point.value;

  if (key === "steps") {
    const average = point.average;
    const goal = found?.stepGoal ?? null;
    return {
      ...base, value, valueText: value === null ? "No data" : fmtNumber(value), unit: value === null ? "" : "steps",
      delta: value === null || average === null ? "" : stepsText(value, average),
      ...(value === null || average === null ? { verdict: "", range: "" } : stepsShortText(value, average)),
      reason: day === view.today ? STILL_BUILDING : average === null ? "Needs about a week of data for an average." : "",
      notes: goal === null ? [] : [`Goal ${fmtNumber(goal)}.`],
    };
  }
  if (!def) {
    const level = found?.trainingReadinessLevel ?? null;
    const word = value === null || level === null ? "" : sentence(level.charAt(0).toUpperCase() + level.slice(1));
    return {
      ...base, value, valueText: value === null ? "No data" : fmtNumber(value), unit: "", delta: word, verdict: word, range: "",
      reason: "Garmin's own score, shown as it is.", notes: [],
    };
  }
  const result: SignalResult = { ...resultOn(def, days, day), fromYesterday: !past && signal!.fromYesterday };
  const notes: string[] = [];
  if (key === "sleep") {
    const score = found?.sleepScore ?? null;
    if (score !== null) {
      const { band, delta, level } = sleepScoreOn(summaries, day, score);
      notes.push(band === null ? `Sleep score ${score}.` : `Sleep score ${score}: ${verdictText("sleepScore", delta, level, band).replace(/^./, (c) => c.toLowerCase())}.`);
    }
    const start = clockOf(found?.sleepStartLocal ?? null);
    const woke = clockOf(found?.sleepEndLocal ?? null);
    if (start && woke) notes.push(`Asleep ${start} to ${woke}.`);
  }
  const hrvStatus = found?.hrvStatus ?? null;
  if (key === "hrv" && hrvStatus !== null) notes.push(`Garmin's 7-day status: ${sentence(hrvStatus)}.`);
  const unit = value === null ? "" : `${UNIT[def.key]}${result.fromYesterday ? " yesterday" : ""}`.trim();
  return { ...base, value, valueText: valueText(result), unit, delta: deltaText(result), ...shortDeltaText(result), reason: reasonText(result, past), notes };
}

export function detailFor(key: DetailKey, summaries: DailySummary[], strengthDays: ReadonlySet<string>, nowMs: number, on: string | null = null): Detail | null {
  const series = seriesFor(key, summaries, strengthDays, nowMs);
  return series && detailOn(series, on);
}

export const periodName = (days: number): string => (days === 7 ? "7 days" : days === 28 ? "4 weeks" : "3 months");

// The period's average against the usual of the latest day: the line under the chart.
export interface Average { text: string; words: string; level: Level }
export function periodAverage(detail: Detail, days: number, today: string | null = null): Average | null {
  const shown = detail.points.slice(-days);
  // A running day's steps would pull the average down.
  const values = shown.flatMap((p) => (p.value === null || (detail.key === "steps" && p.date === today) ? [] : [p.value]));
  if (values.length === 0) return null;
  // Rounded to what is shown before it is judged, like the edges it is judged against.
  const mean = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  const unit = detail.key === "hrv" ? " ms" : detail.key === "rhr" ? " bpm" : detail.key === "steps" ? " steps" : "";
  const text = `${days === 7 ? "7-day" : days === 28 ? "4-week" : "3-month"} average ${fmtValue(detail.key, mean)}${unit}`;
  const last = detail.points.at(-1)!;
  const outcome = detail.key === "readiness" || detail.key === "steps" ? null : OUTCOME[detail.key];
  const def = SIGNALS.find((d) => d.key === outcome);
  if (def && last.band) {
    const level = levelFor(mean, last.band, def.bad);
    const delta = mean < last.band.low ? mean - last.band.low : mean > last.band.high ? mean - last.band.high : 0;
    return { text, level, words: verdictText(def.key, delta, level, last.band) };
  }
  return { text, level: "neutral", words: last.average === null ? "" : `Your latest 14-day average is ${fmtNumber(last.average)}` };
}

// What a screen reader hears for the chart. Over 4 weeks the days are not read out one by one: the chart
// steps through them.
export function chartSummary(detail: Detail, days: number): string {
  const shown = detail.points.slice(-days);
  const known = shown.flatMap((p) => (p.value === null ? [] : [{ ...p, value: p.value }]));
  const title = `${detail.title}, last ${periodName(days)}`;
  if (known.length === 0) return `${title}: no data.`;
  const f = (n: number): string => fmtValue(detail.key, n);
  const values = known.map((p) => p.value);
  const last = known.at(-1)!;
  const parts = [`${title}: ${known.length} days with data, from ${f(Math.min(...values))} to ${f(Math.max(...values))}.`, `Latest ${f(last.value)} on ${formatDay(last.date)}.`];
  if (known.some((p) => p.band)) {
    const under = known.filter((p) => p.band && p.value < p.band.low).length;
    const above = known.filter((p) => p.band && p.value > p.band.high).length;
    parts.push(`Against your typical range at the time: ${under} ${under === 1 ? "day" : "days"} under, ${above} above.`);
  }
  if (days <= 28) parts.push(shown.map((p) => `${formatDay(p.date)} ${p.value === null ? "no data" : f(p.value)}`).join(", ") + ".");
  return parts.join(" ");
}
