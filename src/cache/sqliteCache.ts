import type { Activity, DailySummary, DateRange, LastSync, StrengthSession, StrengthSet } from "../garmin/data/types.ts";
import { migrate } from "./migrate.ts";
import { STRENGTH_TYPE, SYNC_KEYS, type Cache, type SqlDriver } from "./types.ts";

interface ActivityRow { id: number; name: string | null; start_utc: string | null; start_local: string | null; type: string | null; duration_s: number | null; calories: number | null; avg_hr: number | null }
interface SetRow { activity_id: number; set_order: number; exercise_key: string | null; reps: number | null; weight_kg: number | null; set_type: string | null }
interface SummaryRow {
  date: string; steps: number | null; step_goal: number | null; resting_hr: number | null; avg_stress: number | null; body_battery_high: number | null;
  body_battery_low: number | null; sleep_seconds: number | null; sleep_score: number | null; hrv_last_night_avg: number | null; hrv_status: string | null;
  sleep_start_utc: string | null; sleep_end_utc: string | null; sleep_start_local: string | null; sleep_end_local: string | null;
  training_readiness: number | null; training_readiness_level: string | null;
}
const ID_CHUNK = 500; // bound parameters per query, well under SQLite's limit
const toActivity = (r: ActivityRow): Activity => ({ id: r.id, name: r.name, startUtc: r.start_utc, startLocal: r.start_local, type: r.type, durationSeconds: r.duration_s, calories: r.calories, avgHeartRate: r.avg_hr });
const toSet = (r: SetRow): StrengthSet => ({ activityId: r.activity_id, order: r.set_order, exerciseKey: r.exercise_key, reps: r.reps, weightKg: r.weight_kg, setType: r.set_type });
const toSummary = (r: SummaryRow): DailySummary => ({
  date: r.date, steps: r.steps, stepGoal: r.step_goal, restingHeartRate: r.resting_hr, avgStress: r.avg_stress, bodyBatteryHigh: r.body_battery_high,
  bodyBatteryLow: r.body_battery_low, sleepSeconds: r.sleep_seconds, sleepScore: r.sleep_score, hrvLastNightAvg: r.hrv_last_night_avg, hrvStatus: r.hrv_status,
  sleepStartUtc: r.sleep_start_utc, sleepEndUtc: r.sleep_end_utc, sleepStartLocal: r.sleep_start_local, sleepEndLocal: r.sleep_end_local,
  trainingReadiness: r.training_readiness, trainingReadinessLevel: r.training_readiness_level,
});

export class SqliteCache implements Cache {
  private db: SqlDriver;
  private constructor(db: SqlDriver) { this.db = db; }
  // Runs the migrations, then returns the cache.
  static async open(db: SqlDriver): Promise<SqliteCache> {
    await migrate(db);
    return new SqliteCache(db);
  }

  upsertActivities(activities: Activity[]): Promise<void> {
    return this.db.transaction(async () => {
      for (const a of activities) {
        await this.db.run(
          `INSERT INTO activities (id, name, start_utc, start_local, type, duration_s, calories, avg_hr) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, start_utc = excluded.start_utc, start_local = excluded.start_local, type = excluded.type,
             duration_s = excluded.duration_s, calories = excluded.calories, avg_hr = excluded.avg_hr`,
          [a.id, a.name, a.startUtc, a.startLocal, a.type, a.durationSeconds, a.calories, a.avgHeartRate],
        );
      }
    });
  }
  replaceStrengthSets(activityId: number, sets: StrengthSet[]): Promise<void> {
    return this.db.transaction(async () => {
      await this.db.run("DELETE FROM strength_sets WHERE activity_id = ?", [activityId]);
      for (const s of sets) {
        await this.db.run("INSERT INTO strength_sets (activity_id, set_order, exercise_key, reps, weight_kg, set_type) VALUES (?, ?, ?, ?, ?, ?)", [activityId, s.order, s.exerciseKey, s.reps, s.weightKg, s.setType]);
      }
    });
  }
  async upsertDailySummary(s: DailySummary): Promise<void> {
    await this.db.run(
      `INSERT INTO daily_summary (date, steps, step_goal, resting_hr, avg_stress, body_battery_high, body_battery_low, sleep_seconds, sleep_score, hrv_last_night_avg, hrv_status,
         sleep_start_utc, sleep_end_utc, sleep_start_local, sleep_end_local, training_readiness, training_readiness_level)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET steps = excluded.steps, step_goal = excluded.step_goal, resting_hr = excluded.resting_hr, avg_stress = excluded.avg_stress,
         body_battery_high = excluded.body_battery_high, body_battery_low = excluded.body_battery_low, sleep_seconds = excluded.sleep_seconds,
         sleep_score = excluded.sleep_score, hrv_last_night_avg = excluded.hrv_last_night_avg, hrv_status = excluded.hrv_status,
         sleep_start_utc = excluded.sleep_start_utc, sleep_end_utc = excluded.sleep_end_utc, sleep_start_local = excluded.sleep_start_local,
         sleep_end_local = excluded.sleep_end_local, training_readiness = excluded.training_readiness, training_readiness_level = excluded.training_readiness_level`,
      [s.date, s.steps, s.stepGoal, s.restingHeartRate, s.avgStress, s.bodyBatteryHigh, s.bodyBatteryLow, s.sleepSeconds, s.sleepScore, s.hrvLastNightAvg, s.hrvStatus,
        s.sleepStartUtc, s.sleepEndUtc, s.sleepStartLocal, s.sleepEndLocal, s.trainingReadiness, s.trainingReadinessLevel],
    );
  }
  async setSyncState(key: string, value: string | null): Promise<void> {
    if (value === null) await this.db.run("DELETE FROM sync_state WHERE key = ?", [key]);
    else await this.db.run("INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, value]);
  }
  async getSyncState(key: string): Promise<string | null> {
    return (await this.db.all<{ value: string }>("SELECT value FROM sync_state WHERE key = ?", [key]))[0]?.value ?? null;
  }

  async getActivities(range: DateRange): Promise<Activity[]> {
    const rows = await this.db.all<ActivityRow>(
      "SELECT * FROM activities WHERE substr(start_local, 1, 10) BETWEEN ? AND ? ORDER BY start_utc, id", [range.from, range.to]);
    return rows.map(toActivity);
  }
  private strengthRows(range: DateRange): Promise<ActivityRow[]> {
    return this.db.all<ActivityRow>(
      "SELECT * FROM activities WHERE type = ? AND substr(start_local, 1, 10) BETWEEN ? AND ? ORDER BY start_utc, id", [STRENGTH_TYPE, range.from, range.to]);
  }
  async getStrengthSessions(range: DateRange): Promise<StrengthSession[]> {
    const rows = await this.strengthRows(range);
    const out: StrengthSession[] = [];
    for (const r of rows) {
      const sets = await this.db.all<SetRow>("SELECT * FROM strength_sets WHERE activity_id = ? ORDER BY set_order", [r.id]);
      out.push({ activity: toActivity(r), sets: sets.map(toSet) });
    }
    return out;
  }
  async getStrengthSessionsBatched(range: DateRange): Promise<StrengthSession[]> {
    const rows = await this.strengthRows(range);
    const sets = new Map<number, StrengthSet[]>(rows.map((r) => [r.id, []]));
    for (let i = 0; i < rows.length; i += ID_CHUNK) {
      const ids = rows.slice(i, i + ID_CHUNK).map((r) => r.id);
      const found = await this.db.all<SetRow>(`SELECT * FROM strength_sets WHERE activity_id IN (${ids.map(() => "?").join(", ")}) ORDER BY activity_id, set_order`, ids);
      for (const s of found) sets.get(s.activity_id)!.push(toSet(s));
    }
    return rows.map((r) => ({ activity: toActivity(r), sets: sets.get(r.id)! }));
  }
  async getDailySummaries(range: DateRange): Promise<DailySummary[]> {
    const rows = await this.db.all<SummaryRow>("SELECT * FROM daily_summary WHERE date BETWEEN ? AND ? ORDER BY date", [range.from, range.to]);
    return rows.map(toSummary);
  }
  async getLastSync(): Promise<LastSync> {
    return readLastSync((k) => this.getSyncState(k));
  }
}

export async function readLastSync(get: (key: string) => Promise<string | null>): Promise<LastSync> {
  const from = await get(SYNC_KEYS.notSyncedFrom);
  const to = await get(SYNC_KEYS.notSyncedTo);
  return {
    lastSyncedDate: await get(SYNC_KEYS.lastSyncedDate),
    lastSyncAt: await get(SYNC_KEYS.lastSyncAt),
    notSynced: from !== null && to !== null ? { from, to } : null,
  };
}
