// "Export my data": everything the cache holds, as one plain object. The sign-in is not in the cache
// (tokens live in SecureStore), and sync state is read by name, so only the keys in SYNC_KEYS go out.
import { SYNC_KEYS, type Cache } from "../cache/types.ts";
import type { Activity, DailySummary, StrengthSet } from "../garmin/data/types.ts";

export interface CachedData {
  dailySummaries: DailySummary[];
  activities: Activity[];
  strengthSessions: { activityId: number; sets: StrengthSet[] }[]; // the activity itself is in `activities`
  syncState: Record<string, string>;
}

const WIDE = { from: "0000-01-01", to: "9999-12-31" };

export async function readCachedData(cache: Cache): Promise<CachedData> {
  const syncState: Record<string, string> = {};
  for (const key of Object.values(SYNC_KEYS)) {
    const value = await cache.getSyncState(key);
    if (value !== null) syncState[key] = value;
  }
  return {
    dailySummaries: await cache.getDailySummaries(WIDE),
    activities: await cache.getActivities(WIDE),
    strengthSessions: (await cache.getStrengthSessionsBatched(WIDE)).map((s) => ({ activityId: s.activity.id, sets: s.sets })),
    syncState,
  };
}
