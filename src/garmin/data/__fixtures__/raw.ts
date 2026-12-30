// Made-up responses shaped like Garmin's. No real personal data.
export const ACTIVITIES = [
  { activityId: 9000000001, activityName: "Upper body A", startTimeGMT: "2026-09-04 17:30:00", startTimeLocal: "2026-09-04 19:30:00",
    activityType: { typeId: 13, typeKey: "strength_training" }, duration: 3600.5, calories: 410, averageHR: 118 },
  { activityId: 9000000002, startTimeGMT: "2026-09-05 06:00:00", startTimeLocal: "2026-09-05 08:00:00",
    activityType: { typeKey: "running" }, duration: 1800, calories: 300, averageHR: 150 },
];
export const ACTIVITIES_MISSING = [
  { activityId: 9000000003 },
  { activityName: "no id, dropped", startTimeGMT: "2026-09-06 06:00:00" },
  { activityId: 9000000004, activityName: 42, startTimeGMT: "garbage", activityType: {}, duration: "long", calories: null },
];

export const SETS = {
  activityId: 9000000001,
  exerciseSets: [
    { duration: 40, repetitionCount: 10, weight: 40000, setType: "ACTIVE", exercises: [{ category: "BENCH_PRESS", name: "DUMBBELL_BENCH_PRESS", probability: 100 }] },
    { duration: 60, repetitionCount: null, weight: null, setType: "REST", exercises: [] },
    { duration: 35, repetitionCount: 8, weight: 62500, setType: "ACTIVE", exercises: [{ category: "BENCH_PRESS", name: "BARBELL_BENCH_PRESS" }] },
    { duration: 30, repetitionCount: 12, weight: 40000, setType: "ACTIVE", exercises: [{ category: "ROW", name: "DUMBBELL_BENCH_PRESS" }] },
  ],
};
export const SETS_MISSING = { activityId: 9000000001, exerciseSets: [{}, { exercises: [{ name: "PLANK" }], weight: "heavy" }] };

export const USER_SUMMARY = {
  calendarDate: "2026-09-04", totalSteps: 8123, dailyStepGoal: 7500, restingHeartRate: 52, averageStressLevel: 31,
  bodyBatteryHighestValue: 92, bodyBatteryLowestValue: 14,
};
export const USER_SUMMARY_MISSING = { calendarDate: "2026-09-04", totalSteps: null };
// Sleep window in epoch milliseconds. GMT 21:40 to 05:50; the Local pair is the wall clock two hours ahead,
// 23:40 to 07:50, written as if it were UTC.
export const SLEEP = { dailySleepDTO: { sleepTimeSeconds: 27000, sleepStartTimestampGMT: 1788471600000, sleepEndTimestampGMT: 1788501000000,
  sleepStartTimestampLocal: 1788478800000, sleepEndTimestampLocal: 1788508200000, sleepScores: { overall: { value: 81, qualifierKey: "GOOD" } } } };
export const SLEEP_MISSING = { dailySleepDTO: { sleepTimeSeconds: null, sleepStartTimestampGMT: null, sleepEndTimestampLocal: "soon" } };
export const HRV = { hrvSummary: { weeklyAvg: 47, lastNightAvg: 44, status: "BALANCED" } };
export const HRV_MISSING = { hrvSummary: {} };

// Training Readiness: a list, one entry per update. A day with two entries (the morning value and a later
// update) listed in the "wrong" order, so picking by position would be wrong.
export const READINESS = [
  { calendarDate: "2026-09-04", timestamp: "2026-09-04T12:10:00.0", timestampLocal: "2026-09-04T14:10:00.0", level: "LOW", score: 38, inputContext: "UPDATE_REALTIME_VARIABLES" },
  { calendarDate: "2026-09-04", timestamp: "2026-09-04T05:55:00.0", timestampLocal: "2026-09-04T07:55:00.0", level: "MODERATE", score: 55, inputContext: "AFTER_WAKEUP_RESET" },
];
// No entry is marked as the morning one: the earliest timestamp wins.
export const READINESS_UNMARKED = [
  { timestamp: "2026-09-04T14:00:00.0", level: "LOW", score: 30 },
  { timestamp: "2026-09-04T06:00:00.0", level: "HIGH", score: 71 },
  { timestamp: "2026-09-04T09:00:00.0", level: "MODERATE", score: 60 },
];
export const READINESS_MISSING = [{ timestamp: "2026-09-04T06:00:00.0", level: "HIGH", score: null }, { score: "high" }];
