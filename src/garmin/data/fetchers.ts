// Typed fetchers. They only build Garmin paths and hand the JSON to the mappers; `get` is the paced,
// retrying request function from requester.ts, which goes through authedFetch and nothing else.
import { mapActivities, mapDailySummary, mapStrengthSets } from "./mappers.ts";
import type { Activity, DailySummary, DateRange, StrengthSet } from "./types.ts";

// Resolves to the parsed JSON, or null when Garmin has nothing for it (204 or 404).
export type Get = (path: string) => Promise<unknown>;

export const ACTIVITY_PAGE_SIZE = 100;

export async function fetchActivities(get: Get, range: DateRange, pageSize: number = ACTIVITY_PAGE_SIZE): Promise<Activity[]> {
  const out: Activity[] = [];
  for (let start = 0; ; start += pageSize) {
    const raw = await get(`/activitylist-service/activities/search/activities?startDate=${range.from}&endDate=${range.to}&start=${start}&limit=${pageSize}`);
    const page = Array.isArray(raw) ? raw : [];
    out.push(...mapActivities(page));
    if (page.length < pageSize) return out;
  }
}
export const rawStrengthSets = (get: Get, activityId: number): Promise<unknown> => get(`/activity-service/activity/${activityId}/exerciseSets`);
export async function fetchStrengthSets(get: Get, activityId: number): Promise<StrengthSet[]> {
  return mapStrengthSets(activityId, await rawStrengthSets(get, activityId));
}
// Four calls: the day's summary, sleep, HRV and Training Readiness.
export async function fetchDailySummary(get: Get, displayName: string, date: string): Promise<DailySummary> {
  const summary = await get(`/usersummary-service/usersummary/daily/${encodeURIComponent(displayName)}?calendarDate=${date}`);
  const sleep = await get(`/sleep-service/sleep/dailySleepData?nonSleepBufferMinutes=60&date=${date}`);
  const hrv = await get(`/hrv-service/hrv/${date}`);
  const readiness = await get(`/metrics-service/metrics/trainingreadiness/${date}`);
  return mapDailySummary(date, { summary, sleep, hrv, readiness });
}

// What a sync asks of a data source. The sync itself does not know which way in was used.
export interface Fetchers {
  activities(get: Get, range: DateRange): Promise<Activity[]>;
  strengthSets: ((get: Get, activityId: number) => Promise<StrengthSet[]>) | null; // null: the source has none
  // Summary fields the source cannot provide: a day already cached keeps its own.
  absent: readonly (keyof Omit<DailySummary, "date">)[];
  // Called once for a run over `range`; returns the reader for each day in it.
  days(get: Get, range: DateRange): (date: string) => Promise<DailySummary>;
}
// The Garmin sign-in's source: one set of calls per day.
export const garminFetchers = (displayName: string): Fetchers => ({
  activities: (get, range) => fetchActivities(get, range),
  strengthSets: fetchStrengthSets,
  absent: [],
  days: (get) => (date) => fetchDailySummary(get, displayName, date),
});
