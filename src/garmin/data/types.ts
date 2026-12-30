// What the cache holds and the screens read. Every field is optional: a field Garmin did not send is
// null, never zero. Dates are "YYYY-MM-DD"; times are ISO 8601 strings.
export interface DateRange { from: string; to: string } // inclusive, local calendar dates

export interface Activity {
  id: number;
  name: string | null; // the workout's own name, for example "Upper body A"
  startUtc: string | null; // "2026-09-04T17:30:00Z"
  startLocal: string | null; // "2026-09-04T19:30:00", no zone
  type: string | null; // Garmin's typeKey, for example "strength_training"
  durationSeconds: number | null;
  calories: number | null;
  avgHeartRate: number | null;
}

export interface StrengthSet {
  activityId: number;
  order: number; // position in Garmin's list, from 0
  exerciseKey: string | null; // "CATEGORY/NAME", for example "BENCH_PRESS/DUMBBELL_BENCH_PRESS"
  reps: number | null;
  weightKg: number | null; // Garmin sends grams; converted by the mapper
  setType: string | null; // as Garmin sends it ("ACTIVE", "REST")
}

export interface StrengthSession { activity: Activity; sets: StrengthSet[] }

export interface DailySummary {
  date: string;
  steps: number | null;
  stepGoal: number | null;
  restingHeartRate: number | null;
  avgStress: number | null;
  bodyBatteryHigh: number | null;
  bodyBatteryLow: number | null;
  sleepSeconds: number | null;
  sleepScore: number | null;
  hrvLastNightAvg: number | null;
  hrvStatus: string | null; // Garmin's 7 day status, for example "BALANCED"
  sleepStartUtc: string | null; // "2026-09-03T21:40:00Z"
  sleepEndUtc: string | null;
  sleepStartLocal: string | null; // "2026-09-03T23:40:00", wall clock, no zone
  sleepEndLocal: string | null;
  trainingReadiness: number | null; // 0 to 100, the day's morning value
  trainingReadinessLevel: string | null; // Garmin's text, for example "MODERATE"
}

export interface LastSync {
  lastSyncedDate: string | null; // every day up to and including this one was fetched
  lastSyncAt: string | null; // ISO time of the last run that finished a day
  notSynced: DateRange | null; // the range the last failed run did not finish
}
