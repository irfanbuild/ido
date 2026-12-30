// Migration 2: the workout name, the sleep window and Training Readiness. Plain ADD COLUMN, so rows
// written by migration 1 keep their data and read the new columns as null until the next sync refills them.
export const migration002: string[] = [
  `ALTER TABLE activities ADD COLUMN name TEXT`,
  `ALTER TABLE daily_summary ADD COLUMN sleep_start_utc TEXT`,
  `ALTER TABLE daily_summary ADD COLUMN sleep_end_utc TEXT`,
  `ALTER TABLE daily_summary ADD COLUMN sleep_start_local TEXT`,
  `ALTER TABLE daily_summary ADD COLUMN sleep_end_local TEXT`,
  `ALTER TABLE daily_summary ADD COLUMN training_readiness REAL`,
  `ALTER TABLE daily_summary ADD COLUMN training_readiness_level TEXT`,
];
