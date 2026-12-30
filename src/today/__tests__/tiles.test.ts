// The tile model and the status rule. See docs/today.md.
import { addDays } from "../../garmin/data/dates.ts";
import type { DailySummary, StrengthSession } from "../../garmin/data/types.ts";
import { evaluateToday, levelFor, tileFor, trendText, type TileData } from "../index.ts";
import { blank, flatDays, FLAT, NOW, TODAY } from "./helpers.ts";

const YESTERDAY = addDays(TODAY, -1);
const week = (today: Partial<DailySummary> = {}, yesterday: Partial<DailySummary> = {}): DailySummary[] =>
  [...flatDays(TODAY).map((d) => (d.date === YESTERDAY ? { ...d, ...yesterday } : d)), { ...blank(TODAY), ...FLAT, ...today }];
const data = (summaries: DailySummary[], more: Partial<TileData> = {}): TileData =>
  ({ view: evaluateToday(summaries, NOW), summaries, rows: [], activities: [], history: [] as StrengthSession[], today: TODAY, ...more });

describe("status level", () => {
  const band = { low: 48, high: 52 }; // half-width 2
  it.each([[50, "good"], [48, "good"], [47, "watch"], [46, "watch"], [45.9, "bad"], [60, "good"]])("a low-is-bad %s is %s", (value, level) => {
    expect(levelFor(value as number, band, "low")).toBe(level);
  });
  it.each([[52, "good"], [53, "watch"], [54, "watch"], [54.1, "bad"], [30, "good"]])("a high-is-bad %s is %s", (value, level) => {
    expect(levelFor(value as number, band, "high")).toBe(level);
  });
  it("is neutral without a value or a usual", () => {
    expect(levelFor(null, band, "low")).toBe("neutral");
    expect(levelFor(50, null, "low")).toBe("neutral");
  });
});

describe("tiles", () => {
  it("gives a signal its value, words, level and the last 7 days with the usual band", () => {
    const tile = tileFor("hrv", data(week({ hrvLastNightAvg: 47 })))!;
    expect(tile).toMatchObject({ title: "HRV status", value: "47", unit: "ms", words: "1 ms below your typical range (48–52)", level: "watch", target: "hrv" });
    expect(tile.spark!.band).toEqual({ low: 48, high: 52 });
    expect(tile.spark!.points.map((p) => p.value)).toEqual([50, 50, 50, 50, 50, 50, 47]);
    expect(tileFor("rhr", data(week({ restingHeartRate: 70 })))).toMatchObject({ words: "13 bpm well above your typical range (53–57)", level: "bad" });
    expect(tileFor("rhr", data(week({ restingHeartRate: 40 })))).toMatchObject({ words: "13 bpm below your typical range (53–57)", level: "good" });
    expect(tileFor("sleep", data(week({ sleepSeconds: 5 * 3600 })))).toMatchObject({ value: "5h 00m", words: "1h\u00a040m well below your typical range (6h\u00a040m–7h\u00a020m)", level: "bad" });
  });
  it("ends a part-day signal's week yesterday, and keeps a missing day as a gap", () => {
    const list = week({}, { avgStress: 41 }).map((d) => (d.date === addDays(TODAY, -3) ? { ...d, avgStress: null } : d));
    const tile = tileFor("stress", data(list))!;
    expect(tile.spark!.points.at(-1)).toEqual({ date: YESTERDAY, value: 41 });
    expect(tile.spark!.points.map((p) => p.value)).toContain(null);
    expect(tile.spoken).toContain("Today's is still building");
  });
  it("hides a tile with nothing to show", () => {
    const empty = data([]);
    for (const key of ["activity", "streak", "hrv", "rhr", "steps", "readiness", "sleep", "charge", "stress"] as const) expect(tileFor(key, empty)).toBeNull();
    expect(tileFor("rhr", data(week({ restingHeartRate: null })))).toBeNull();
    expect(tileFor("steps", data(week({ steps: null })))).toBeNull();
    expect(tileFor("readiness", data(week()))).toBeNull();
    expect(tileFor("streak", data(week(), { history: null }))).toBeNull();
  });
  it("says it is learning, or nothing while the days are still loading", () => {
    const few = week().slice(-5);
    expect(tileFor("hrv", data(few))).toMatchObject({ words: "Learning your typical range", level: "neutral" });
    expect(tileFor("hrv", data(few, { filling: { done: 5, total: 90 } }))!.words).toBe("");
  });
  it("never scores steps: neutral, against the average, with no band", () => {
    const tile = tileFor("steps", data(week({ steps: 1920 })))!;
    expect(tile).toMatchObject({ value: "1,920", words: "6,080 below your 14-day average (8,000)", level: "neutral", trend: "falling this week" });
    expect(tile.spark!.band).toBeNull();
  });
  it("shows Training Readiness as Garmin's number and level, with a read-only detail", () => {
    expect(tileFor("readiness", data(week({ trainingReadiness: 72, trainingReadinessLevel: "MODERATE" })))).toMatchObject({ value: "72", words: "Moderate", level: "neutral", target: "readiness" });
  });
  it("counts a day's activities by name when they have no duration", () => {
    const rows = [{ id: 1, title: "Run", kind: "", detail: "", heartRate: null }, { id: 2, title: "Walk", kind: "", detail: "", heartRate: null }];
    expect(tileFor("activity", data(week(), { rows }))).toMatchObject({ value: "2", unit: "activities", words: "Run and 1 more", target: "activity" });
  });
  it("describes the week in a phrase", () => {
    expect(trendText([50, 50, 51, 50, 50, 50, 50], 2)).toBe("steady this week");
    expect(trendText([40, 41, null, 45, 46, 47, 48], 2)).toBe("rising this week");
    expect(trendText([null, null, null, null, null, 1, 2], 2)).toBe("");
  });
});
