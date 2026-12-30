// Migration 1: the four cache tables. Statements are idempotent, and the runner (../migrate.ts)
// records the version, so a second run does nothing.
export const migration001: string[] = [
  `CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY, start_utc TEXT, start_local TEXT, type TEXT, duration_s REAL, calories REAL, avg_hr REAL)`,
  `CREATE INDEX IF NOT EXISTS activities_start_local ON activities (start_local)`,
  `CREATE TABLE IF NOT EXISTS strength_sets (
    activity_id INTEGER NOT NULL, set_order INTEGER NOT NULL, exercise_key TEXT, reps INTEGER, weight_kg REAL, set_type TEXT,
    PRIMARY KEY (activity_id, set_order))`,
  `CREATE TABLE IF NOT EXISTS daily_summary (
    date TEXT PRIMARY KEY, steps INTEGER, step_goal INTEGER, resting_hr REAL, avg_stress REAL, body_battery_high REAL, body_battery_low REAL,
    sleep_seconds REAL, sleep_score REAL, hrv_last_night_avg REAL, hrv_status TEXT)`,
  `CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];
