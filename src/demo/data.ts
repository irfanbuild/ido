// Made-up demo data: 90 days of daily summaries and three strength sessions a week, ending on `today`.
// Strength: three sessions a week, shaped like the owner data (volume climbs, one lift stalls, one dips at the end),
// with a short week now and then so the streak and two of the five badges are earned, three in progress.
// Nothing here comes from a real account. Tickets 004 and 005 extend this fixture set, they do not
// add a second one. Deterministic: the same `today` always gives the same rows.
import { MemoryCache, STRENGTH_TYPE, SYNC_KEYS, type Cache } from "../cache/index.ts";
import { addDays, eachDate } from "../garmin/data/dates.ts";
import type { Activity, DailySummary, StrengthSet } from "../garmin/data/types.ts";
import { mondayOf } from "../strength/index.ts";

export const DEMO_NAME = "Demo Runner";
export const DEMO_DAYS = 90;

// Weeks before this one whose Friday is missed, so the last three completed weeks are a streak, no 8
// week window has 7 hits (Steady stays open) and there are fewer than 50 sessions.
const SHORT_WEEKS = [4, 8, 10];

const round = (n: number): number => Math.round(n);

const LIFTS: Record<string, { key: string; start: number }> = {
  squat: { key: "SQUAT/BARBELL_BACK_SQUAT", start: 60 },
  bench: { key: "BENCH_PRESS/BARBELL_BENCH_PRESS", start: 45 },
  row: { key: "ROW/BARBELL_ROW", start: 40 },
  press: { key: "SHOULDER_PRESS/BARBELL_SHOULDER_PRESS", start: 30 },
  deadlift: { key: "DEADLIFT/BARBELL_DEADLIFT", start: 80 },
};
// Monday, Wednesday and Friday sessions rotate through these lifts.
const PLAN: string[][] = [["squat", "bench", "row"], ["deadlift", "press"], ["squat", "press", "row"]];

// A 14 day cycle: five days 3 units up, five 3 units down, four on the mean. Any 14 days in a row
// therefore have a sample SD of 2.63 units, so rules.ts computes a band of mean +/- 3.95 units
// (HRV: 46 +/- 3.95, which reads 42 to 50). The demo HRV baseline is made up for that; it is not Garmin's.
const CYCLE = [3, -3, 3, -3, 0, 3, -3, 0, 3, -3, 0, -3, 3, 0];
const swing = (day: number): number => CYCLE[day % CYCLE.length]!;

// A made-up night: up at 6:30, after the night's sleep and 15 minutes awake.
function demoSleepWindow(date: string, sleepSeconds: number): Pick<DailySummary, "sleepStartUtc" | "sleepEndUtc" | "sleepStartLocal" | "sleepEndLocal"> {
  const end = Date.parse(`${date}T06:30:00Z`);
  const start = new Date(end - (sleepSeconds + 900) * 1000).toISOString().slice(0, 19);
  return { sleepStartUtc: `${start}Z`, sleepEndUtc: `${date}T06:30:00Z`, sleepStartLocal: start, sleepEndLocal: `${date}T06:30:00` };
}

export function demoDailySummary(date: string, day: number): DailySummary {
  const w = swing(day);
  const sleepSeconds = 435 * 60 + 600 * w;
  return {
    date, steps: round(8200 + 500 * w), stepGoal: 9000, restingHeartRate: 56 - w, avgStress: round(30 - 1.5 * w), // a low-HRV day also reads a higher resting heart rate and stress
    bodyBatteryHigh: 85 + 2 * w, bodyBatteryLow: 22 + 2 * w, sleepSeconds,
    sleepScore: 80 + w, hrvLastNightAvg: 46 + w, hrvStatus: "BALANCED",
    ...demoSleepWindow(date, sleepSeconds), trainingReadiness: null, trainingReadinessLevel: null,
  };
}

// The three demo days Today can show. Each rewrites the last two days: today's HRV, resting heart rate,
// sleep and steps, and yesterday's Body Battery peak and stress (the part-day numbers, see docs/today.md).
export const DEMO_DAY_NAMES = ["Recovery low", "Mostly steady", "All clear"];
const DEMO_DAY: Record<string, { hrv: number; rhr: number; sleepMin: number; steps: number; hrvStatus: string; battery: number; stress: number }> = {
  "Recovery low": { hrv: 36, rhr: 65, sleepMin: 500, steps: 1920, hrvStatus: "LOW", battery: 45, stress: 41 }, // sleep fine, four of five off
  "Mostly steady": { hrv: 40, rhr: 56, sleepMin: 430, steps: 4300, hrvStatus: "UNBALANCED", battery: 85, stress: 30 }, // HRV off, the rest in range
  "All clear": { hrv: 47, rhr: 56, sleepMin: 440, steps: 6100, hrvStatus: "BALANCED", battery: 86, stress: 29 },
};
export async function applyDemoDay(name: string, cache: Cache, today: string): Promise<void> {
  const d = DEMO_DAY[name];
  if (!d) return;
  const day = DEMO_DAYS - 1;
  const yesterday = addDays(today, -1);
  await cache.upsertDailySummary({ ...demoDailySummary(today, day), hrvLastNightAvg: d.hrv, restingHeartRate: d.rhr, sleepSeconds: d.sleepMin * 60, ...demoSleepWindow(today, d.sleepMin * 60), steps: d.steps, hrvStatus: d.hrvStatus });
  await cache.upsertDailySummary({ ...demoDailySummary(yesterday, day - 1), bodyBatteryHigh: d.battery, avgStress: d.stress });
}

export function demoStrength(date: string, day: number, id: number, n: number): { activity: Activity; sets: StrengthSet[] } {
  const lifts = PLAN[n % PLAN.length] ?? [];
  const weeks = Math.floor(day / 7);
  const sets: StrengthSet[] = [];
  for (const name of lifts) {
    const lift = LIFTS[name]!;
    // Two and a half kilos more every second week; the press stalls, so there is something to nudge about.
    let kg = lift.start + (name === "press" ? 0 : 2.5 * Math.floor(weeks / 2));
    if (name === "row" && day >= DEMO_DAYS - 8) kg -= 5; // the last two rows are lighter: a lift that dips but is still up on the range's first
    const setCount = 2 + Math.floor(weeks / 7); // one more set later on: volume climbs, but not to double
    for (let s = 0; s < setCount; s++) {
      sets.push({ activityId: id, order: sets.length, exerciseKey: lift.key, reps: 8 - Math.min(s, 3), weightKg: kg, setType: "ACTIVE" });
      sets.push({ activityId: id, order: sets.length, exerciseKey: null, reps: null, weightKg: null, setType: "REST" });
    }
  }
  return {
    activity: { id, name: new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }), startUtc: `${date}T17:30:00Z`, startLocal: `${date}T19:30:00`, type: STRENGTH_TYPE, durationSeconds: 3000 + 120 * lifts.length, calories: 280 + 40 * lifts.length, avgHeartRate: 118 },
    sets,
  };
}

export async function loadDemoCache(today: string, syncedAt: string, cache: MemoryCache = new MemoryCache()): Promise<MemoryCache> {
  const dates = eachDate(addDays(today, 1 - DEMO_DAYS), today);
  let session = 0;
  for (const [day, date] of dates.entries()) {
    await cache.upsertDailySummary(demoDailySummary(date, day));
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 1 Monday, 3 Wednesday, 5 Friday
    if (weekday === 1 || weekday === 3 || weekday === 5) {
      const n = session++; // a missed day still takes its turn in the plan
      const weeksAgo = (Date.parse(mondayOf(today)) - Date.parse(mondayOf(date))) / (7 * 86_400_000);
      if (weekday === 5 && SHORT_WEEKS.includes(weeksAgo)) continue;
      const { activity, sets } = demoStrength(date, day, 9_000_000 + day, n);
      await cache.upsertActivities([activity]);
      await cache.replaceStrengthSets(activity.id, sets);
    }
  }
  await applyDemoDay(DEMO_DAY_NAMES[0]!, cache, today);
  await cache.setSyncState(SYNC_KEYS.lastSyncedDate, today);
  await cache.setSyncState(SYNC_KEYS.lastSyncAt, syncedAt);
  return cache;
}
