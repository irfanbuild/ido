import { addDays } from "../../garmin/data/dates.ts";
import type { DailySummary } from "../../garmin/data/types.ts";
import { BAND_SD, bandFor, evaluateToday, meanSd, MIN_HALF_WIDTH, type SignalKey, type TodayView } from "../rules.ts";
import { blank, days, flatDays, FLAT, NOW, TODAY } from "./helpers.ts";

const YESTERDAY = addDays(TODAY, -1);
// A flat fortnight ending yesterday plus a row for today.
// Body Battery and stress are read from yesterday while the shown day is today; the rest from today.
const change_ = (key: SignalKey, change: Partial<DailySummary>): DailySummary[] =>
  key === "bodyBattery" || key === "stress" ? withToday({}, flatDays(TODAY).map((d) => (d.date === YESTERDAY ? { ...d, ...change } : d))) : withToday(change);
const withToday = (today: Partial<DailySummary>, base: DailySummary[] = flatDays(TODAY)): DailySummary[] => [...base, { ...blank(TODAY), ...FLAT, ...today }];
const view = (s: DailySummary[]): TodayView => evaluateToday(s, NOW)!;
const sig = (v: TodayView, k: SignalKey) => v.signals.find((x) => x.key === k)!;

describe("meanSd and the band", () => {
  it("computes the mean and the sample standard deviation", () => {
    const { mean, sd } = meanSd([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(mean).toBe(5);
    expect(sd).toBeCloseTo(Math.sqrt(32 / 7), 10);
  });
  it("is mean plus or minus BAND_SD sample SDs when the spread is wide", () => {
    const values = [40, 60, 40, 60, 40, 60, 40, 60];
    const { mean, sd } = meanSd(values);
    const b = bandFor("hrv", values)!;
    expect(b.low).toBe(Math.round(mean - BAND_SD * sd));
    expect(b.high).toBe(Math.round(mean + BAND_SD * sd));
  });
  it("lets the minimum half-width take over on a flat baseline, per signal", () => {
    for (const key of Object.keys(MIN_HALF_WIDTH) as SignalKey[]) {
      const b = bandFor(key, Array(10).fill(100))!;
      expect(b.sd).toBe(0);
      expect(b.high - b.low).toBe(2 * MIN_HALF_WIDTH[key]);
    }
    expect(MIN_HALF_WIDTH).toEqual({ hrv: 2, restingHeartRate: 2, sleep: 20, bodyBattery: 5, stress: 3 });
  });
  it("has no baseline under 7 days, and has one at 7", () => {
    expect(bandFor("hrv", Array(6).fill(50))).toBeNull();
    expect(bandFor("hrv", Array(7).fill(50))).not.toBeNull();
  });
});

describe("one signal against its band (flat fortnight: HRV 50 +/- 2, resting heart rate 55 +/- 2, sleep 7h +/- 20 min, Body Battery 80 +/- 5, stress 30 +/- 3)", () => {
  it("counts each signal off only in its bad direction", () => {
    const bad: [SignalKey, Partial<DailySummary>][] = [
      ["hrv", { hrvLastNightAvg: 47 }], ["restingHeartRate", { restingHeartRate: 58 }], ["sleep", { sleepSeconds: 7 * 3600 - 21 * 60 }],
      ["bodyBattery", { bodyBatteryHigh: 74 }], ["stress", { avgStress: 34 }],
    ];
    for (const [key, change] of bad) {
      // The part-day signals are read from yesterday while the shown day is today, so change both days.
      const rows = change_(key, change);
      expect(sig(view(rows), key).status).toBe("off");
    }
  });
  it("never counts a move in the good direction as off", () => {
    const good: [SignalKey, Partial<DailySummary>][] = [
      ["hrv", { hrvLastNightAvg: 70 }], ["restingHeartRate", { restingHeartRate: 40 }], ["sleep", { sleepSeconds: 9 * 3600 }],
      ["bodyBattery", { bodyBatteryHigh: 100 }], ["stress", { avgStress: 10 }],
    ];
    for (const [key, change] of good) {
      const rows = change_(key, change);
      expect(sig(view(rows), key).status).toBe("better");
      expect(view(rows).verdict.kind).toBe("clear");
    }
  });
  it("treats a value exactly on the band edge as in, and just beyond it as off", () => {
    expect(sig(view(withToday({ hrvLastNightAvg: 48 })), "hrv").status).toBe("in");
    expect(sig(view(withToday({ hrvLastNightAvg: 47.99 })), "hrv").status).toBe("off");
    expect(sig(view(withToday({ restingHeartRate: 57 })), "restingHeartRate").status).toBe("in");
    expect(sig(view(withToday({ restingHeartRate: 57.01 })), "restingHeartRate").status).toBe("off");
  });
  it("reports the distance beyond the nearest edge", () => {
    expect(sig(view(withToday({ hrvLastNightAvg: 42 })), "hrv").delta).toBe(-6);
    expect(sig(view(withToday({ hrvLastNightAvg: 49 })), "hrv").delta).toBe(0);
  });
  it("excludes a signal with no value, or with under 7 baseline days", () => {
    const v = view(withToday({ hrvLastNightAvg: 47, restingHeartRate: null }));
    expect(sig(v, "restingHeartRate").status).toBe("missing");
    expect(v.verdict.scored).toBe(4);
    const short = view([...flatDays(TODAY, 6), { ...blank(TODAY), ...FLAT }]);
    expect(sig(short, "hrv").status).toBe("no-baseline");
    expect(short.verdict.kind).toBe("insufficient");
    expect(sig(view([...flatDays(TODAY, 7), { ...blank(TODAY), ...FLAT }]), "hrv").status).toBe("in");
  });
  it("uses only days with data in the baseline", () => {
    // 14 days but only 6 with HRV: no HRV baseline. Add one more day with HRV: baseline.
    const six = days(TODAY, 14, (i) => ({ ...FLAT, hrvLastNightAvg: i < 6 ? 50 : null }));
    expect(sig(view([...six, { ...blank(TODAY), ...FLAT }]), "hrv").status).toBe("no-baseline");
    const seven = days(TODAY, 14, (i) => ({ ...FLAT, hrvLastNightAvg: i < 7 ? 50 : null }));
    expect(sig(view([...seven, { ...blank(TODAY), ...FLAT }]), "hrv").band?.days).toBe(7);
  });
  it("looks back 14 days only", () => {
    const old = days(TODAY, 20, (i) => ({ ...FLAT, hrvLastNightAvg: i < 6 ? 10 : 50 })); // the 6 oldest are outside the window
    expect(sig(view([...old, { ...blank(TODAY), ...FLAT }]), "hrv").band).toMatchObject({ mean: 50, days: 14 });
  });
});

describe("verdict", () => {
  // Off signals by number: HRV, resting heart rate, sleep are today's; Body Battery and stress are yesterday's.
  const off = (names: SignalKey[]): TodayView => {
    const change: Partial<DailySummary> = {};
    const yChange: Partial<DailySummary> = {};
    if (names.includes("hrv")) change.hrvLastNightAvg = 40;
    if (names.includes("restingHeartRate")) change.restingHeartRate = 70;
    if (names.includes("sleep")) change.sleepSeconds = 4 * 3600;
    if (names.includes("bodyBattery")) yChange.bodyBatteryHigh = 40;
    if (names.includes("stress")) yChange.avgStress = 60;
    return view(withToday(change, flatDays(TODAY).map((d) => (d.date === YESTERDAY ? { ...d, ...yChange } : d))));
  };
  it("0 off: all clear", () => {
    const v = off([]).verdict;
    expect(v).toMatchObject({ kind: "clear", headline: "All clear. Everything is in your normal.", off: [] });
  });
  it("1 off: names the signal", () => {
    expect(off(["restingHeartRate"]).verdict.headline).toBe("Mostly steady. Resting heart rate is off your normal.");
    expect(off(["hrv"]).verdict.headline).toBe("Mostly steady. HRV is off your normal.");
    expect(off(["stress"]).verdict.headline).toBe("Mostly steady. Stress is off your normal.");
  });
  it("2 off: names both, second in lower case", () => {
    expect(off(["hrv", "sleep"]).verdict.headline).toBe("Mostly steady. HRV and sleep are off your normal.");
    expect(off(["sleep", "bodyBattery"]).verdict.headline).toBe("Mostly steady. Sleep and Body Battery are off your normal.");
  });
  it("3 or more off: recovery low", () => {
    expect(off(["hrv", "sleep", "stress"]).verdict).toMatchObject({ kind: "low", headline: "Recovery low. Keep tomorrow light." });
    expect(off(["hrv", "restingHeartRate", "sleep", "bodyBattery", "stress"]).verdict.kind).toBe("low");
  });
  it("fewer than 3 signals with a baseline: no verdict", () => {
    const rows = days(TODAY, 14, () => ({ hrvLastNightAvg: 50, sleepSeconds: 25200 }));
    const v = view([...rows, { ...blank(TODAY), hrvLastNightAvg: 50, sleepSeconds: 25200 }]).verdict;
    expect(v).toMatchObject({ kind: "insufficient", headline: "Not enough history yet", scored: 2 });
  });
});

describe("the shown day", () => {
  it("is today when it has HRV and sleep", () => {
    const v = view(withToday({}));
    expect(v.shown).toBe(TODAY);
    expect(v.label).toBeNull();
  });
  it("falls back to the latest day with HRV and sleep, labelled Yesterday's data", () => {
    const v = view([...flatDays(TODAY), { ...blank(TODAY), steps: 100, hrvLastNightAvg: 50 }]); // today has HRV but no sleep
    expect(v.shown).toBe(YESTERDAY);
    expect(v.label).toBe("Yesterday's data");
  });
  it("labels an older day with its date", () => {
    const v = view(flatDays(addDays(TODAY, -3)));
    expect(v.shown).toBe(addDays(TODAY, -4));
    expect(v.label).toBe("Data from Sat 28 Nov");
  });
  it("takes Body Battery and stress from yesterday only when the shown day is today", () => {
    const rows = withToday({ bodyBatteryHigh: 10, avgStress: 90 });
    const v = view(rows);
    expect(sig(v, "bodyBattery")).toMatchObject({ day: YESTERDAY, fromYesterday: true, value: 80, status: "in" });
    expect(sig(v, "stress")).toMatchObject({ day: YESTERDAY, fromYesterday: true, value: 30 });
    expect(sig(v, "hrv")).toMatchObject({ day: TODAY, fromYesterday: false });
    // Today is not complete: yesterday is the shown day and its own numbers count.
    const fallback = view([...flatDays(TODAY).map((d) => (d.date === YESTERDAY ? { ...d, bodyBatteryHigh: 60 } : d)), { ...blank(TODAY), bodyBatteryHigh: 10 }]);
    expect(sig(fallback, "bodyBattery")).toMatchObject({ day: YESTERDAY, fromYesterday: false, value: 60 });
  });
  it("builds the baseline of a part-day card from the 14 days before the day it shows", () => {
    const base = flatDays(TODAY).map((d) => (d.date === YESTERDAY ? { ...d, bodyBatteryHigh: 70 } : d));
    // Yesterday's own peak (70) must not be in its baseline.
    expect(sig(view(withToday({}, base)), "bodyBattery").band?.mean).toBe(80);
    // HRV's baseline runs up to yesterday.
    expect(sig(view(withToday({}, base)), "hrv").band?.days).toBe(14);
  });
  it("is null with no day that has HRV and sleep", () => {
    expect(evaluateToday([], NOW)).toBeNull();
    expect(evaluateToday([{ ...blank(TODAY), steps: 5 }], NOW)).toBeNull();
    expect(evaluateToday([{ ...blank(addDays(TODAY, 1)), ...FLAT }], NOW)).toBeNull(); // a day in the future is ignored
  });
});

describe("steps", () => {
  it("compare with the 14 day average and are never scored", () => {
    const v = view(withToday({ steps: 1000 }));
    expect(v.steps).toEqual({ value: 1000, goal: 9000, average: 8000 });
    expect(v.signals.map((s) => s.key)).not.toContain("steps");
    expect(v.verdict.kind).toBe("clear");
  });
  it("have no average under 7 days", () => {
    expect(view([...flatDays(TODAY, 6), { ...blank(TODAY), ...FLAT }]).steps.average).toBeNull();
  });
});
