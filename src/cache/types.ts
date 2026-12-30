import type { Activity, DailySummary, DateRange, LastSync, StrengthSession, StrengthSet } from "../garmin/data/types.ts";

export type SqlValue = string | number | null;
// The smallest surface a SQLite binding must offer. Drivers live in drivers/; nothing else in
// src/cache/ knows which one runs.
export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<{ changes: number }>;
  all<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  // Commits when `fn` resolves, rolls back when it throws. Not nested.
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}

export interface Cache {
  // Writes are upserts: writing the same data again changes nothing.
  upsertActivities(activities: Activity[]): Promise<void>;
  replaceStrengthSets(activityId: number, sets: StrengthSet[]): Promise<void>;
  upsertDailySummary(summary: DailySummary): Promise<void>;
  setSyncState(key: string, value: string | null): Promise<void>; // null removes the key
  getSyncState(key: string): Promise<string | null>;
  // Reads, by local calendar date, inclusive.
  getActivities(range: DateRange): Promise<Activity[]>;
  getStrengthSessions(range: DateRange): Promise<StrengthSession[]>;
  getStrengthSessionsBatched(range: DateRange): Promise<StrengthSession[]>; // the same result in two reads, for long histories
  getDailySummaries(range: DateRange): Promise<DailySummary[]>;
  getLastSync(): Promise<LastSync>;
}

export const SYNC_KEYS = { lastSyncedDate: "last_synced_date", lastSyncAt: "last_sync_at", notSyncedFrom: "not_synced_from", notSyncedTo: "not_synced_to", historyFrom: "history_from", historyTo: "history_to" } as const;
export const STRENGTH_TYPE = "strength_training";
