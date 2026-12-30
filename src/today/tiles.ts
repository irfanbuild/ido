// What each Home tile says: one value, words against the usual, a status level and the last 7 days.
// Null when there is nothing to show, and the tile is then not drawn. Pure; rules in docs/today.md.
import { addDays, eachDate } from "../garmin/data/dates.ts";
import type { Activity, DailySummary, StrengthSession } from "../garmin/data/types.ts";
import type { CardKey } from "../prefs/todayCards.ts";
import { card, nearBadge, sessionsUpTo, streakAt, WEEKLY_TARGET } from "../streaks/index.ts";
import type { DetailKey, Point } from "./detail.ts";
import { ALL_HISTORY, learningText, signalReadyDays, type Filling } from "./learning.ts";
import { meanSd, MIN_HALF_WIDTH, SIGNALS, type SignalKey, type TodayView } from "./rules.ts";
import { levelOf, type Level } from "./status.ts";
import { deltaText, fmtMinutes, fmtNumber, stepsText, UNIT, valueText, type ActivityRow } from "./words.ts";

export const SPARK_DAYS = 7;
export const STEPS_TREND_MIN = 1000; // steps: a smaller move over the week reads as steady
export const READINESS_TREND_MIN = 5; // points, likewise

export const TILE_TITLES: Record<CardKey, string> = {
  activity: "My Day", streak: "Streak", hrv: "HRV status", rhr: "Resting heart rate", steps: "Steps",
  readiness: "Training Readiness", sleep: "Sleep", charge: "Body Battery", stress: "Stress",
};

// Where a tap goes: a signal detail, the day's activities, or Badges.
export type Target = DetailKey | "activity" | "badges";
export interface Spark { points: Point[]; band: { low: number; high: number } | null }
export interface Tile {
  key: CardKey;
  title: string;
  value: string; // empty when there is only something to say (a streak at 0)
  unit: string;
  words: string;
  level: Level;
  spark: Spark | null;
  trend: string; // "steady this week", for the spoken label
  target: Target | null;
  done?: number; // streak only: this week's sessions, up to the target
  spoken: string;
}

export interface TileData {
  view: TodayView | null;
  summaries: DailySummary[];
  rows: ActivityRow[]; // the shown day's activities
  activities: Activity[];
  history: StrengthSession[] | null; // every cached strength session, null until read
  today: string;
  filling?: Filling; // older days still on their way from the first sync
}

// The last week against the start of it: the later half of the days with data against the earlier half.
export function trendText(values: (number | null)[], minDifference: number): string {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 3) return "";
  const half = Math.floor(known.length / 2);
  const diff = meanSd(known.slice(-half)).mean - meanSd(known.slice(0, half)).mean;
  return Math.abs(diff) < minDifference ? "steady this week" : diff > 0 ? "rising this week" : "falling this week";
}

function week(summaries: DailySummary[], end: string, pick: (d: DailySummary) => number | null): Point[] {
  const byDate = new Map(summaries.map((s) => [s.date, s]));
  return eachDate(addDays(end, 1 - SPARK_DAYS), end).map((date) => { const s = byDate.get(date); return { date, value: s ? pick(s) : null }; });
}

type Parts = Omit<Tile, "key" | "title" | "spoken" | "trend" | "spark"> & { spark?: Spark; minDifference?: number; note?: string };
function make(key: CardKey, { spark, minDifference = 0, note = "", ...parts }: Parts): Tile {
  const trend = spark ? trendText(spark.points.map((p) => p.value), minDifference) : "";
  const title = TILE_TITLES[key];
  const said = [title, [parts.value, parts.unit].filter(Boolean).join(" "), parts.words, trend && trend.charAt(0).toUpperCase() + trend.slice(1), note];
  return { key, title, spark: spark ?? null, trend, ...parts, spoken: said.filter(Boolean).map((x) => x.replace(/\.$/, "")).join(". ") };
}

const SIGNAL_TILES: Partial<Record<CardKey, { signal: SignalKey; target: DetailKey }>> = {
  sleep: { signal: "sleep", target: "sleep" }, charge: { signal: "bodyBattery", target: "charge" }, stress: { signal: "stress", target: "stress" },
  hrv: { signal: "hrv", target: "hrv" }, rhr: { signal: "restingHeartRate", target: "rhr" },
};

// The tiles of the five signals the verdict scores: only these missing is worth a line on Home.
export const isScoredTile = (key: CardKey): boolean => SIGNAL_TILES[key] !== undefined;

function signalTile(key: CardKey, signal: SignalKey, target: DetailKey, { view, summaries, filling }: TileData): Tile | null {
  const r = view?.signals.find((x) => x.key === signal);
  if (!r || r.value === null) return null;
  // Without a usual only because its days are still loading: the hero and the status line say that once.
  const learning = learningText(filling, signalReadyDays(signal)) !== null;
  const pick = SIGNALS.find((d) => d.key === signal)!.pick;
  return make(key, {
    value: valueText(r), unit: `${UNIT[signal]}${r.fromYesterday ? " yesterday" : ""}`.trim(), words: r.band ? deltaText(r) : learning ? "" : "Learning your typical range", level: levelOf(r), target,
    spark: { points: week(summaries, r.day, pick), band: r.band && { low: r.band.low, high: r.band.high } }, minDifference: MIN_HALF_WIDTH[signal],
    note: r.fromYesterday ? "Today's is still building" : "",
  });
}

function activityTile({ rows, activities }: TileData): Tile | null {
  if (rows.length === 0) return null;
  const ids = new Set(rows.map((r) => r.id));
  const seconds = activities.reduce((sum, a) => sum + (ids.has(a.id) ? (a.durationSeconds ?? 0) : 0), 0);
  const count = rows.length === 1 ? "activity" : "activities";
  const type = rows[0]!.kind || rows[0]!.title; // its type, never Garmin's free text; without a name the title is the type
  return make("activity", {
    value: seconds > 0 ? fmtMinutes(seconds / 60) : String(rows.length), unit: seconds > 0 ? "" : count,
    words: rows.length === 1 ? type : `${type} and ${rows.length - 1} more`, level: "neutral", target: "activity",
  });
}

// Needs a strength session in the cache. It goes by today's date, not the shown day. The
// line is what is left to the nearest badge, else card.ts's.
function streakTile({ history, today, filling }: TileData): Tile | null {
  if (history === null || sessionsUpTo(history, today).length === 0) return null;
  // A streak counted over part of the history would be wrong, so it waits for all of it.
  const learning = learningText(filling, ALL_HISTORY);
  if (learning !== null) return make("streak", { value: "", unit: "", words: learning, level: "neutral", target: "badges" });
  const { streak } = streakAt(history, today);
  const { text, sessions } = card(history, today);
  return make("streak", { value: streak === 0 ? "" : String(streak), unit: streak === 0 ? "" : "week streak", words: nearBadge(history, today) ?? text, level: "neutral", target: "badges", done: Math.min(sessions, WEEKLY_TARGET) });
}

// Against the 14-day average, never scored, so neutral and with no band.
function stepsTile({ view, summaries }: TileData): Tile | null {
  if (view === null || view.steps.value === null) return null;
  const { value, average } = view.steps;
  const words = average === null ? "" : stepsText(value, average);
  return make("steps", { value: fmtNumber(value), unit: "steps", words, level: "neutral", target: "steps", spark: { points: week(summaries, view.shown, (d) => d.steps), band: null }, minDifference: STEPS_TREND_MIN });
}

// Garmin's own number and level, shown as they are: no usual range and no part in the verdict.
function readinessTile({ view, summaries }: TileData): Tile | null {
  const day = view === null ? undefined : summaries.find((x) => x.date === view.shown);
  if (!day || day.trainingReadiness === null) return null;
  const level = (day.trainingReadinessLevel ?? "").toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return make("readiness", { value: String(Math.round(day.trainingReadiness)), unit: "", words: level, level: "neutral", target: "readiness", spark: { points: week(summaries, day.date, (d) => d.trainingReadiness), band: null }, minDifference: READINESS_TREND_MIN });
}

export function tileFor(key: CardKey, data: TileData): Tile | null {
  const signal = SIGNAL_TILES[key];
  if (signal) return signalTile(key, signal.signal, signal.target, data);
  return key === "activity" ? activityTile(data) : key === "streak" ? streakTile(data) : key === "steps" ? stepsTile(data) : readinessTile(data);
}
