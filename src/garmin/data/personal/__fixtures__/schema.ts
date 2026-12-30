// SCHEMA-DERIVED, NOT REAL DATA. Shapes and field names come from the component schemas of Garmin's
// Personal API Swagger ("Garmin Connect Personal API" 1.0.0); every value is made up. No reply of the
// real API has been seen by these tests.
export const userDailySummary = (calendarDate: string) => ({
  calendarDate, source: "garmin", includesWellnessData: true, includesActivityData: true,
  movement: { steps: { goal: 10000, value: 5000, distanceInMeters: 3810 } },
  heartRate: { minValue: 48, maxValue: 150, restingValue: 55, alertCount: 0 },
  stress: { avgLevel: 31, maxLevel: 90, qualifier: "balanced" },
  bodyBattery: { minValue: 10, maxValue: 85, chargedValue: 80, drainedValue: 70, latestValue: 40 },
});
export const userDailySummaries = (dates: string[]) => ({ data: dates.map(userDailySummary) });

// DailySleepDTO: the times are "string (date-time), in ms" in the schema; here as epoch ms.
export const dailySleep = (calendarDate: string) => ({
  calendarDate, sleepTimeSeconds: 27000,
  sleepStartTimestampGMT: Date.parse(`${calendarDate}T00:00:00Z`) - 3_600_000,
  sleepEndTimestampGMT: Date.parse(`${calendarDate}T06:30:00Z`),
  sleepStartTimestampLocal: Date.parse(`${calendarDate}T00:00:00Z`) - 3_600_000,
  sleepEndTimestampLocal: Date.parse(`${calendarDate}T06:30:00Z`),
  sleepScores: { overall: { value: 78, qualifierKey: "FAIR" } },
});

export const hrvDailySummaries = (dates: string[]) => ({
  userProfilePk: 1, hrvSummaries: dates.map((calendarDate) => ({ calendarDate, weeklyAvg: 50, lastNightAvg: 47, status: "BALANCED" })),
});

export const summarizedActivity = (activityId: number, date: string, typeKey = "strength_training") => ({
  activityId, activityName: "Made-up session", startTimeLocal: `${date} 18:00:00`, startTimeGMT: `${date} 10:00:00`,
  activityType: { typeId: 13, typeKey, parentTypeId: 29 }, duration: 2400.5, calories: 300, averageHR: 110,
});
