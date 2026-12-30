// Backfill and incremental sync into the cache, and the cache-only reads. Upserts only. The first sync
// (planHistory, syncHistory) goes newest day first and keeps the days still to fetch in sync_state.
import { SYNC_KEYS, STRENGTH_TYPE, type Cache } from "../../cache/index.ts";
import { BASELINE_READY_DAYS } from "../../today/learning.ts";
import { addDays, localDateOf, eachDate } from "./dates.ts";
import { garminFetchers, type Fetchers } from "./fetchers.ts";
import { createRequester, realClock, type Clock } from "./requester.ts";
import type { Activity, DailySummary, DateRange, LastSync } from "./types.ts";

export const DEFAULT_BACKFILL_DAYS = 90;
export const OVERLAP_DAYS = 2;
// The first pass of the first sync: what Today needs to open with a verdict and all three rings. Body Battery
// and stress show yesterday's value, so their usual needs one day more than the others'.
export const RECENT_DAYS = BASELINE_READY_DAYS + 1;

export interface DataDeps {
  authedFetch: (path: string) => Promise<Response>; // from createGarminAuth
  displayName: string;
  fetchers?: Fetchers; // the data source; the Garmin sign-in's when not given
  cache: Cache;
  clock?: Clock;
}
export type SyncResult =
  | { ok: true; range: DateRange; requests: number }
  | { ok: false; error: unknown; notSynced: DateRange; requests: number }; // earlier days stay saved

// The days of the first sync still to fetch (one unbroken range, taken from its newest end).
export interface History extends DateRange {
  recentFrom: string; // the oldest day of the first pass
  done: number;
  total: number;
}
export type HistoryResult = { ok: true; requests: number } | { ok: false; error: unknown; requests: number };

const isoOf = (ms: number): string => new Date(ms).toISOString();

export function createGarminData(deps: DataDeps) {
  const { cache } = deps;
  const clock = deps.clock ?? realClock;
  // One pacer per instance: every sync shares it, so concurrent and back-to-back syncs obey the same gap.
  const requester = createRequester(deps.authedFetch, clock);
  const source = deps.fetchers ?? garminFetchers(deps.displayName);
  const get = (path: string): Promise<unknown> => requester.get(path);

  async function readNotSynced(): Promise<DateRange | null> {
    const from = await cache.getSyncState(SYNC_KEYS.notSyncedFrom);
    const to = await cache.getSyncState(SYNC_KEYS.notSyncedTo);
    return from && to ? { from, to } : null;
  }
  // A successful range clears the not-synced marker only where it covers it; otherwise the marker shrinks.
  async function shrinkNotSynced(done: DateRange): Promise<void> {
    const ns = await readNotSynced();
    if (!ns) return;
    let { from, to } = ns;
    if (done.from <= from && done.to >= to) { from = ""; to = ""; }
    else if (done.from <= from && done.to >= from) from = addDays(done.to, 1);
    else if (done.to >= to && done.from <= to) to = addDays(done.from, -1);
    else return;
    await cache.setSyncState(SYNC_KEYS.notSyncedFrom, from || null);
    await cache.setSyncState(SYNC_KEYS.notSyncedTo, to || null);
  }

  // One day: its strength sets and summary, then the marks that say it is in.
  async function fetchDay(date: string, activities: Activity[], summaryOf: ReturnType<Fetchers["days"]>): Promise<void> {
    for (const a of activities) {
      if (source.strengthSets && a.type === STRENGTH_TYPE && a.startLocal?.slice(0, 10) === date) await cache.replaceStrengthSets(a.id, await source.strengthSets(get, a.id));
    }
    await cache.upsertDailySummary(await keepAbsent(await summaryOf(date)));
  }
  // What this source cannot say stays as cached (from the other way in), not overwritten with null.
  async function keepAbsent(day: DailySummary): Promise<DailySummary> {
    if (source.absent.length === 0) return day;
    const [old] = await cache.getDailySummaries({ from: day.date, to: day.date });
    return old ? { ...day, ...Object.fromEntries(source.absent.map((field) => [field, old[field]])) } : day;
  }
  async function advanceLastSync(date: string): Promise<void> {
    const prev = await cache.getSyncState(SYNC_KEYS.lastSyncedDate);
    if (prev === null || prev < date) await cache.setSyncState(SYNC_KEYS.lastSyncedDate, date);
  }

  async function history(o: { days?: number } = {}): Promise<History | null> {
    const from = await cache.getSyncState(SYNC_KEYS.historyFrom);
    const to = await cache.getSyncState(SYNC_KEYS.historyTo);
    if (!from || !to || from > to) return null;
    const total = o.days ?? DEFAULT_BACKFILL_DAYS;
    return { from, to, recentFrom: addDays(from, total - Math.min(RECENT_DAYS, total)), done: Math.max(0, total - eachDate(from, to).length), total };
  }

  // On a cache that never finished a day, records the whole first range as still to fetch. Otherwise nothing.
  async function planHistory(o: { days?: number; now: number }): Promise<void> {
    if ((await cache.getSyncState(SYNC_KEYS.lastSyncedDate)) !== null || (await history(o)) !== null) return;
    const to = localDateOf(o.now);
    const from = addDays(to, 1 - (o.days ?? DEFAULT_BACKFILL_DAYS));
    await cache.setSyncState(SYNC_KEYS.historyFrom, from);
    await cache.setSyncState(SYNC_KEYS.historyTo, to);
    await cache.setSyncState(SYNC_KEYS.notSyncedFrom, from);
    await cache.setSyncState(SYNC_KEYS.notSyncedTo, to);
  }

  // Fetches the planned days still missing, newest first, down to `since` (default: all of them). Each day
  // is marked as soon as it is stored, so a run cut short is resumed without fetching a day again.
  // Calls take turns, so two of them never fetch the same day.
  // `onActivities`: the run's workout list is in (asked for before the first day); `onDay`: a day is stored.
  interface HistoryRun { days?: number; since?: string; onActivities?: (activities: Activity[]) => unknown; onDay?: (date: string, summary: DailySummary) => unknown }
  let turn: Promise<unknown> = Promise.resolve();
  function syncHistory(o: HistoryRun = {}): Promise<HistoryResult> {
    const run = turn.then(() => runHistory(o));
    turn = run.catch(() => undefined);
    return run;
  }
  async function runHistory(o: HistoryRun): Promise<HistoryResult> {
    const start = requester.requests;
    const used = (): number => requester.requests - start;
    const pending = await history(o);
    const since = pending && o.since !== undefined && o.since > pending.from ? o.since : pending?.from;
    if (!pending || since === undefined || since > pending.to) return { ok: true, requests: 0 };
    try {
      const activities = await source.activities(get, { from: since, to: pending.to });
      await o.onActivities?.(activities);
      const summaryOf = source.days(get, { from: since, to: pending.to });
      for (let date = pending.to; date >= since; date = addDays(date, -1)) {
        const own = activities.filter((a) => a.startLocal?.slice(0, 10) === date);
        await cache.upsertActivities(own); // with its day, so a session never shows without its sets for long
        await fetchDay(date, own, summaryOf);
        await advanceLastSync(date);
        await cache.setSyncState(SYNC_KEYS.lastSyncAt, isoOf(clock.now()));
        const next = addDays(date, -1);
        if (next < pending.from) {
          await cache.setSyncState(SYNC_KEYS.historyFrom, null);
          await cache.setSyncState(SYNC_KEYS.historyTo, null);
        } else await cache.setSyncState(SYNC_KEYS.historyTo, next);
        await shrinkNotSynced({ from: date, to: date });
        const [summary] = await cache.getDailySummaries({ from: date, to: date });
        await o.onDay?.(date, summary!);
      }
      return { ok: true, requests: used() };
    } catch (error) {
      // The pending range already says what is left.
      return { ok: false, error, requests: used() };
    }
  }

  async function syncRange(range: DateRange): Promise<SyncResult> {
    const req = requester;
    const startRequests = req.requests;
    const used = (): number => req.requests - startRequests;
    // lastSyncedDate only moves while the synced days stay contiguous: a range that starts after a hole must not hide it.
    const lastAtStart = await cache.getSyncState(SYNC_KEYS.lastSyncedDate);
    const nsAtStart = await readNotSynced();
    const contiguous = lastAtStart === null ? nsAtStart === null || range.from <= nsAtStart.from : range.from <= addDays(lastAtStart, 1);
    let failedFrom = range.from;
    try {
      const activities = await source.activities(get, range);
      await cache.upsertActivities(activities);
      const summaryOf = source.days(get, range);
      for (const date of eachDate(range.from, range.to)) {
        failedFrom = date;
        await fetchDay(date, activities, summaryOf);
        if (contiguous) await advanceLastSync(date);
        await cache.setSyncState(SYNC_KEYS.lastSyncAt, isoOf(clock.now()));
      }
      await shrinkNotSynced(range);
      return { ok: true, range, requests: used() };
    } catch (error) {
      // Blocked, InvalidCredentials and NotSignedIn land here too: returned, never retried.
      let notSynced = { from: failedFrom, to: range.to };
      const old = await readNotSynced();
      if (old) notSynced = { from: old.from < notSynced.from ? old.from : notSynced.from, to: old.to > notSynced.to ? old.to : notSynced.to };
      await cache.setSyncState(SYNC_KEYS.notSyncedFrom, notSynced.from);
      await cache.setSyncState(SYNC_KEYS.notSyncedTo, notSynced.to);
      return { ok: false, error, notSynced, requests: used() };
    }
  }

  // First run: the last `days` days up to today (the phone's local date of `now`). After that: from the day after the
  // last synced day, minus OVERLAP_DAYS, so late sleep and HRV get corrected.
  async function syncRecent(o: { days?: number; now: number }): Promise<SyncResult> {
    const to = localDateOf(o.now);
    const last = await cache.getSyncState(SYNC_KEYS.lastSyncedDate);
    const first = addDays(to, 1 - (o.days ?? DEFAULT_BACKFILL_DAYS));
    let from = last === null ? first : addDays(last, 1 - OVERLAP_DAYS);
    // Days the first sync still owes are its own to fetch: the overlap does not reach into them.
    const owed = await history(o);
    if (owed && from <= owed.to) from = addDays(owed.to, 1);
    return syncRange({ from: from > to ? to : from, to });
  }

  return {
    requester, syncRange, syncRecent, planHistory, syncHistory, history,
    getActivities: (r: DateRange) => cache.getActivities(r),
    getStrengthSessions: (r: DateRange) => cache.getStrengthSessions(r),
    getDailySummaries: (r: DateRange) => cache.getDailySummaries(r),
    getLastSync: (): Promise<LastSync> => cache.getLastSync(),
  };
}
export type GarminData = ReturnType<typeof createGarminData>;
