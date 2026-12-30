import { exerciseKey, gramsToKg, mapActivities, mapDailySummary, mapHrv, mapSleep, mapStrengthSets, mapTrainingReadiness, mapUserSummary } from "../mappers.ts";
import * as raw from "../__fixtures__/raw.ts";

describe("activities", () => {
  it("maps a full list", () => {
    expect(mapActivities(raw.ACTIVITIES)).toEqual([
      { id: 9000000001, name: "Upper body A", startUtc: "2026-09-04T17:30:00Z", startLocal: "2026-09-04T19:30:00", type: "strength_training", durationSeconds: 3600.5, calories: 410, avgHeartRate: 118 },
      { id: 9000000002, name: null, startUtc: "2026-09-05T06:00:00Z", startLocal: "2026-09-05T08:00:00", type: "running", durationSeconds: 1800, calories: 300, avgHeartRate: 150 },
    ]);
  });
  it("turns missing fields into null and drops entries without an id", () => {
    expect(mapActivities(raw.ACTIVITIES_MISSING)).toEqual([
      { id: 9000000003, name: null, startUtc: null, startLocal: null, type: null, durationSeconds: null, calories: null, avgHeartRate: null },
      { id: 9000000004, name: null, startUtc: null, startLocal: null, type: null, durationSeconds: null, calories: null, avgHeartRate: null },
    ]);
    expect(mapActivities(null)).toEqual([]);
  });
});

describe("strength sets", () => {
  it("maps grams to kilograms and keys the exercise by category and name", () => {
    expect(mapStrengthSets(9000000001, raw.SETS)).toEqual([
      { activityId: 9000000001, order: 0, exerciseKey: "BENCH_PRESS/DUMBBELL_BENCH_PRESS", reps: 10, weightKg: 40, setType: "ACTIVE" },
      { activityId: 9000000001, order: 1, exerciseKey: null, reps: null, weightKg: null, setType: "REST" },
      { activityId: 9000000001, order: 2, exerciseKey: "BENCH_PRESS/BARBELL_BENCH_PRESS", reps: 8, weightKg: 62.5, setType: "ACTIVE" },
      { activityId: 9000000001, order: 3, exerciseKey: "ROW/DUMBBELL_BENCH_PRESS", reps: 12, weightKg: 40, setType: "ACTIVE" },
    ]);
  });
  it("pins the conversion: 40000 is 40 kg, a missing weight is null and not 0", () => {
    expect(gramsToKg(40000)).toBe(40);
    expect(gramsToKg(undefined)).toBeNull();
    expect(gramsToKg(null)).toBeNull();
    expect(gramsToKg("40000")).toBeNull();
  });
  it("keeps the same exercise name in two categories apart", () => {
    expect(exerciseKey("BENCH_PRESS", "DUMBBELL_BENCH_PRESS")).not.toBe(exerciseKey("ROW", "DUMBBELL_BENCH_PRESS"));
    expect(exerciseKey(undefined, undefined)).toBeNull();
  });
  it("copes with missing fields", () => {
    expect(mapStrengthSets(1, raw.SETS_MISSING)).toEqual([
      { activityId: 1, order: 0, exerciseKey: null, reps: null, weightKg: null, setType: null },
      { activityId: 1, order: 1, exerciseKey: "PLANK", reps: null, weightKg: null, setType: null },
    ]);
    expect(mapStrengthSets(1, null)).toEqual([]);
  });
});

describe("daily summary", () => {
  it("maps each endpoint", () => {
    expect(mapUserSummary(raw.USER_SUMMARY)).toEqual({ steps: 8123, stepGoal: 7500, restingHeartRate: 52, avgStress: 31, bodyBatteryHigh: 92, bodyBatteryLow: 14 });
    expect(mapSleep(raw.SLEEP)).toEqual({
      sleepSeconds: 27000, sleepScore: 81, sleepStartUtc: "2026-09-03T21:40:00Z", sleepEndUtc: "2026-09-04T05:50:00Z",
      sleepStartLocal: "2026-09-03T23:40:00", sleepEndLocal: "2026-09-04T07:50:00",
    });
    expect(mapTrainingReadiness(raw.READINESS)).toEqual({ trainingReadiness: 55, trainingReadinessLevel: "MODERATE" });
    expect(mapHrv(raw.HRV)).toEqual({ hrvLastNightAvg: 44, hrvStatus: "BALANCED" });
  });
  it("combines them", () => {
    expect(mapDailySummary("2026-09-04", { summary: raw.USER_SUMMARY, sleep: raw.SLEEP, hrv: raw.HRV, readiness: raw.READINESS })).toEqual({
      date: "2026-09-04", steps: 8123, stepGoal: 7500, restingHeartRate: 52, avgStress: 31, bodyBatteryHigh: 92, bodyBatteryLow: 14,
      sleepSeconds: 27000, sleepScore: 81, hrvLastNightAvg: 44, hrvStatus: "BALANCED",
      sleepStartUtc: "2026-09-03T21:40:00Z", sleepEndUtc: "2026-09-04T05:50:00Z", sleepStartLocal: "2026-09-03T23:40:00", sleepEndLocal: "2026-09-04T07:50:00",
      trainingReadiness: 55, trainingReadinessLevel: "MODERATE",
    });
  });
  it("stores a missing field as null, never 0, and survives missing endpoints", () => {
    const nulls = { steps: null, stepGoal: null, restingHeartRate: null, avgStress: null, bodyBatteryHigh: null, bodyBatteryLow: null, sleepSeconds: null, sleepScore: null, hrvLastNightAvg: null, hrvStatus: null, sleepStartUtc: null, sleepEndUtc: null, sleepStartLocal: null, sleepEndLocal: null, trainingReadiness: null, trainingReadinessLevel: null };
    expect(mapDailySummary("d", { summary: raw.USER_SUMMARY_MISSING, sleep: raw.SLEEP_MISSING, hrv: raw.HRV_MISSING, readiness: raw.READINESS_MISSING })).toEqual({ date: "d", ...nulls });
    expect(mapDailySummary("d", {})).toEqual({ date: "d", ...nulls });
    expect(mapDailySummary("d", { summary: "x", sleep: [1], hrv: 5, readiness: "x" })).toEqual({ date: "d", ...nulls });
  });
});

describe("sleep window", () => {
  it("keeps GMT and Local apart: Local is the wall clock, two hours ahead in the fixture", () => {
    const s = mapSleep(raw.SLEEP);
    expect(s.sleepStartUtc).toBe("2026-09-03T21:40:00Z");
    expect(s.sleepStartLocal).toBe("2026-09-03T23:40:00");
    expect(s.sleepStartLocal!.endsWith("Z")).toBe(false);
    expect(Date.parse(s.sleepStartLocal! + "Z") - Date.parse(s.sleepStartUtc!)).toBe(2 * 3600_000);
  });
  it("maps a missing, null or non numeric timestamp to null", () => {
    expect(mapSleep(raw.SLEEP_MISSING)).toMatchObject({ sleepStartUtc: null, sleepEndUtc: null, sleepStartLocal: null, sleepEndLocal: null });
    expect(mapSleep({ dailySleepDTO: { sleepStartTimestampGMT: 1e20 } }).sleepStartUtc).toBeNull();
    expect(mapSleep(null).sleepEndLocal).toBeNull();
  });
});

describe("training readiness", () => {
  it("takes the entry marked as the morning one, whatever its position", () => {
    expect(mapTrainingReadiness(raw.READINESS)).toEqual({ trainingReadiness: 55, trainingReadinessLevel: "MODERATE" });
  });
  it("without a mark takes the earliest by timestamp", () => {
    expect(mapTrainingReadiness(raw.READINESS_UNMARKED)).toEqual({ trainingReadiness: 71, trainingReadinessLevel: "HIGH" });
  });
  it("an entry without a timestamp loses to a timestamped one, marked or not", () => {
    const m = "AFTER_WAKEUP_RESET";
    expect(mapTrainingReadiness([{ timestamp: "2026-12-05T06:00:00.0", score: 62, inputContext: m }, { score: 80, inputContext: m }]).trainingReadiness).toBe(62);
    expect(mapTrainingReadiness([{ score: 80 }, { timestamp: "2026-12-05T06:00:00.0", score: 62 }]).trainingReadiness).toBe(62);
  });
  it("sleep timestamps outside a sane epoch range are null", () => {
    expect(mapSleep({ dailySleepDTO: { sleepStartTimestampGMT: 8.64e15, sleepEndTimestampGMT: -1 } })).toMatchObject({ sleepStartUtc: null, sleepEndUtc: null });
  });
  it("is null for an empty list, a non list, or entries without a numeric score", () => {
    const none = { trainingReadiness: null, trainingReadinessLevel: null };
    expect(mapTrainingReadiness([])).toEqual(none);
    expect(mapTrainingReadiness(null)).toEqual(none);
    expect(mapTrainingReadiness({ score: 5 })).toEqual(none);
    expect(mapTrainingReadiness(raw.READINESS_MISSING)).toEqual(none);
  });
  it("keeps a score of 0 and a missing level as null", () => {
    expect(mapTrainingReadiness([{ score: 0 }])).toEqual({ trainingReadiness: 0, trainingReadinessLevel: null });
  });
});
