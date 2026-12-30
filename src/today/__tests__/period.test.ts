// The detail screen's periods, picking a day on the chart, the band that moves day by day and the day view.
import { addDays } from "../../garmin/data/dates.ts";
import type { DailySummary } from "../../garmin/data/types.ts";
import { dayRows, detailFor, indexAt, nearestWithData, nightText, periodAfter, periodAverage, PERIODS, STILL_BUILDING, detailOn, judge, seriesFor, SIGNALS, stepsText, stepWithData, swipeStep, bandFor, verdictText, wholeBand } from "../index.ts";
import { blank, days, FLAT, NOW, TODAY } from "./helpers.ts";

const NONE = new Set<string>();
// 30 flat days up to today; `b` counts days back from today.
const month = (patch: (b: number) => Partial<DailySummary> = () => ({})): DailySummary[] =>
  [...days(TODAY, 29, (i) => ({ ...FLAT, ...patch(29 - i) })), { ...blank(TODAY), ...FLAT, ...patch(0) }];

describe("periods", () => {
  it("run Day, Week, 4 Weeks, 3 Months and stop at the ends", () => {
    expect(PERIODS.map((p) => [p.name, p.days])).toEqual([["Day", 1], ["Week", 7], ["4 Weeks", 28], ["3 Months", 90]]);
    expect(periodAfter("week", 1)?.id).toBe("month");
    expect(periodAfter("month", 1)?.id).toBe("quarter");
    expect(periodAfter("week", -1)).toBeNull(); // Day is a tap, never a swipe away
    expect(periodAfter("quarter", 1)).toBeNull();
  });
  it("swipes left to the next one, right to the one before, and leaves short or downward drags", () => {
    expect([swipeStep(-80, 10), swipeStep(80, -10), swipeStep(-40, 0), swipeStep(-80, 60)]).toEqual([1, -1, 0, 0]);
  });
});

describe("picking a day on the chart", () => {
  it("maps x to the day's column and clamps outside the chart", () => {
    expect([0, 49.9, 50, 349, 350, 900, -20].map((x) => indexAt(x, 350, 7))).toEqual([0, 0, 1, 6, 6, 6, 0]);
    expect(indexAt(10, 0, 7)).toBe(6);
  });
  it("moves off a day without data to the closest with some, the later of two", () => {
    const values = [1, null, 3, null, null, 6, null];
    expect([0, 1, 3, 4, 6].map((i) => nearestWithData(values, i))).toEqual([0, 2, 2, 5, 5]);
    expect(nearestWithData([null, null], 1)).toBe(1);
  });
  it("steps over gaps and stays put at the ends", () => {
    const values = [null, 2, null, null, 5];
    expect([stepWithData(values, 4, -1), stepWithData(values, 1, 1), stepWithData(values, 1, -1), stepWithData(values, 4, 1)]).toEqual([1, 4, 1, 4]);
  });
});

describe("the band that moves day by day", () => {
  it("judges each day against the 14 days before it, and shows none until there are 7", () => {
    const detail = detailFor("hrv", month((b) => (b < 10 ? { hrvLastNightAvg: 70 } : {})), NONE, NOW)!;
    const at = (b: number) => detail.points.find((p) => p.date === addDays(TODAY, -b))!;
    expect(detail.points).toHaveLength(90);
    expect(at(60)).toMatchObject({ value: null, band: null, level: "neutral" });
    expect(at(23)).toMatchObject({ value: 50, band: null, level: "neutral" }); // 6 days before it
    expect(at(22).band).toEqual({ low: 48, high: 52 });
    expect(at(9)).toMatchObject({ band: { low: 48, high: 52 }, level: "good" });
    expect(at(0).band!.high).toBeGreaterThan(70); // the band has moved up with the higher days
  });
  it("gives steps a moving average and no band", () => {
    const point = detailFor("steps", month(), NONE, NOW)!.points.at(-1)!;
    expect(point).toMatchObject({ band: null, average: 8000, level: "neutral" });
  });
  it("averages the period against the latest day's usual", () => {
    const detail = detailFor("hrv", month((b) => (b === 0 ? { hrvLastNightAvg: 36 } : {})), NONE, NOW)!;
    expect(periodAverage(detail, 7)).toEqual({ text: "7-day average 48 ms", words: "Within your typical range (48–52)", level: "good" });
  });
});

describe("the picked day", () => {
  const list = month((b) => (b === 5 ? { hrvLastNightAvg: 40, hrvStatus: "LOW" } : {}));
  const picked = addDays(TODAY, -5);
  it("moves the value, words, date and notes to that day", () => {
    const detail = detailFor("hrv", list, new Set([addDays(picked, -1)]), NOW, picked)!;
    expect(detail).toMatchObject({ day: picked, latest: TODAY, label: null, value: 40, delta: "8 ms well below your typical range (48–52)", level: "bad", reason: "A short night, stress or a hard session often does this." });
    expect(detail.notes).toEqual(["Garmin's 7-day status: Low."]);
    expect(detail.followed).toBe("Fri 27 Nov came after a strength session.");
    expect(detailFor("hrv", list, NONE, NOW)!).toMatchObject({ day: TODAY, value: 50, followed: null });
  });
  it("falls back to the latest day for a date off the chart", () => {
    expect(detailFor("hrv", list, NONE, NOW, "2020-01-01")!.day).toBe(TODAY);
  });
});

describe("the day view", () => {
  const list = month((b) => (b === 1 ? { restingHeartRate: null, sleepStartLocal: "2026-11-30T23:05:00", sleepEndLocal: "2026-12-01T06:30:00" } : {}));
  it("lists that day's numbers against its usual, with no row for a missing one", () => {
    const rows = dayRows(list, addDays(TODAY, -1), TODAY);
    expect(rows.map((r) => r.key)).toEqual(["sleep", "charge", "stress", "hrv", "steps"]);
    expect(rows[3]).toMatchObject({ name: "HRV status", value: "50", unit: "ms", words: "Within your typical range (48–52)", level: "good" });
    expect(nightText(list, addDays(TODAY, -1))).toBe("Asleep 11:05 pm to 6:30 am.");
  });
  it("does not judge the part-day numbers of today", () => {
    const rows = dayRows(list, TODAY, TODAY);
    expect(rows.filter((r) => r.words === STILL_BUILDING).map((r) => r.key)).toEqual(["charge", "stress", "steps"]);
    expect(dayRows(list, "2020-01-01", TODAY)).toEqual([]);
  });
});

it("says the verdict as one line: the gap and the typical range, with 'well' for the far level", () => {
  const night = { low: 396, high: 474 };
  expect(verdictText("sleep", 26, "good", night)).toBe("26 min above your typical range (6h\u00a036m–7h\u00a054m)");
  expect(verdictText("sleep", -10, "watch", night)).toBe("10 min below your typical range (6h\u00a036m–7h\u00a054m)");
  expect(verdictText("sleep", -100, "bad", night)).toBe("1h\u00a040m well below your typical range (6h\u00a036m–7h\u00a054m)");
  expect(verdictText("restingHeartRate", 5, "watch", { low: 52, high: 60 })).toBe("5 bpm above your typical range (52–60)");
  expect(verdictText("hrv", 0, "good", { low: 42, high: 50 })).toBe("Within your typical range (42–50)");
  expect(stepsText(1920, 8200)).toBe("6,280 below your 14-day average (8,200)");
});

it("judges against the edges as shown, so a gap never disagrees with the range beside it", () => {
  const rhr = SIGNALS.find((d) => d.key === "restingHeartRate")!;
  const band = { mean: 56, sd: 2, days: 14, ...wholeBand({ low: 52.4, high: 59.6 }) };
  const line = (value: number): string => { const r = judge(rhr, value, band); return verdictText("restingHeartRate", r.delta, r.status === "off" ? "watch" : "good", band); };
  expect([52, 60, 61, 51].map(line)).toEqual([
    "Within your typical range (52–60)", "Within your typical range (52–60)", "1 bpm above your typical range (52–60)", "1 bpm below your typical range (52–60)",
  ]);
  const real = bandFor("hrv", [41, 43, 46, 47, 49, 50, 52])!;
  expect([Number.isInteger(real.low), Number.isInteger(real.high)]).toEqual([true, true]);
});

it("counts a long sleep gap in hours and minutes", () => {
  expect(verdictText("sleep", -95, "bad", { low: 396, high: 474 })).toBe("1h\u00a035m well below your typical range (6h\u00a036m–7h\u00a054m)");
  expect(verdictText("sleep", 59, "good", { low: 396, high: 474 })).toBe("59 min above your typical range (6h\u00a036m–7h\u00a054m)");
});

it("computes the chart's days once per load, and each day's patterns once", () => {
  const series = seriesFor("hrv", month(), NONE, NOW)!;
  const [first, other, again] = [detailOn(series, addDays(TODAY, -3)), detailOn(series, addDays(TODAY, -4)), detailOn(series, addDays(TODAY, -3))];
  expect(other.points).toBe(first.points);
  expect(other.day).not.toBe(first.day);
  expect(again.associations).toBe(first.associations);
});
