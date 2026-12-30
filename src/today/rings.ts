// The three rings, in the order the day happens: Sleep (Garmin sleep score), Body Battery (its peak),
// Stress (average stress), each against the user's own usual. Pure; rules in docs/today.md.
import { addDays, eachDate } from "../garmin/data/dates.ts";
import type { DailySummary } from "../garmin/data/types.ts";
import { BAND_SD, BASELINE_DAYS, meanSd, MIN_BASELINE_DAYS, wholeBand, type SignalKey, type TodayView } from "./rules.ts";
import { levelFor, levelOf, type Level } from "./status.ts";
import { fmtMinutes, usualWords } from "./words.ts";

export const SCORE_MIN_HALF_WIDTH = 5; // points: the smallest half-width of the sleep score's usual range

export type RingKey = "sleep" | "charge" | "stress";
// `level`: the status the arc and the line are coloured by (status.ts).
export interface Ring { key: RingKey; name: string; value: number | null; level: Level; line: string; context: string; spoken: string }

export function sleepScoreOn(summaries: DailySummary[], shown: string, value: number): { line: string; level: Level; band: { low: number; high: number } | null; delta: number } {
  const days = new Set(eachDate(addDays(shown, -BASELINE_DAYS), addDays(shown, -1)));
  const values = summaries.flatMap((s) => (days.has(s.date) && s.sleepScore !== null ? [s.sleepScore] : []));
  if (values.length < MIN_BASELINE_DAYS) return { line: "Learning your usual", level: "neutral", band: null, delta: 0 };
  const { mean, sd } = meanSd(values);
  const half = Math.max(BAND_SD * sd, SCORE_MIN_HALF_WIDTH);
  const band = wholeBand({ low: mean - half, high: mean + half });
  const level = levelFor(value, band, "low");
  const delta = value < band.low ? value - band.low : value > band.high ? value - band.high : 0;
  return { line: usualWords(delta, level), level, band, delta };
}

const ring = (key: RingKey, name: string, value: number | null, line: string, context: string, level: Level = "neutral"): Ring =>
  ({ key, name, value, level, line, context, spoken: [name, value === null ? "No data" : String(Math.round(value)), value === null ? "" : line, context].filter((x) => x !== "").join(". ") });

export function ringsFor(view: TodayView | null, summaries: DailySummary[]): Ring[] {
  const night = view ? summaries.find((s) => s.date === view.shown) : undefined;
  const score = view?.sleepScore ?? null;
  const slept = night?.sleepSeconds ?? null;
  const part = (key: RingKey, name: string, signal: SignalKey, what: string): Ring => {
    const r = view?.signals.find((x) => x.key === signal);
    const context = r ? `${what}${r.fromYesterday ? ", yesterday" : ""}` : what;
    if (!r || r.value === null) return ring(key, name, null, "No data", context);
    return ring(key, name, r.value, r.band ? usualWords(r.delta, levelOf(r)) : "Learning your usual", context, levelOf(r));
  };
  const usual = score === null ? { line: "No data", level: "neutral" as const } : sleepScoreOn(summaries, view!.shown, score);
  return [
    ring("sleep", "Sleep", score, usual.line, slept === null ? "Sleep score" : `Sleep score, ${fmtMinutes(slept / 60)} asleep`, usual.level),
    part("charge", "Body Battery", "bodyBattery", "Daily peak"),
    part("stress", "Stress", "stress", "Average stress"),
  ];
}
