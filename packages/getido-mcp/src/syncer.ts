// Fetching new days from Garmin into the cache. One sync at a time (a second call joins the first). The first
// sync is 90 days, about 4 requests a day at Garmin's pace (a few minutes), so it runs on after the tool that
// started it has answered; `status` and `today` say how far it is.
import { SYNC_KEYS } from "../../../src/cache/types.ts";
import { describeError } from "../../../src/screens/login/messages.ts";
import { createGarminData, DEFAULT_BACKFILL_DAYS, personalFetchers, type Clock } from "../../../src/garmin/data/index.ts";
import { eachDate } from "../../../src/garmin/data/dates.ts";
import { held, tryLock } from "./lock.ts";
import type { Runtime } from "./runtime.ts";

export type SyncOutcome =
  | { ok: true; requests: number }
  // `busy`: another process (a second assistant, a terminal) is running the sync; nothing was fetched here.
  | { ok: false; error: unknown; message: string; signedOut: boolean; busy?: boolean };

export const BUSY_MESSAGE = "A sync is running in another process. Check status in a minute; this one will have its days.";
// Stale when its owner is gone; 30 minutes is only the backstop for a reused pid (see lock.ts). A live sync heartbeats.
const LOCK = { staleMs: 30 * 60_000, heartbeatMs: 20_000 };

export interface SyncProgress { running: boolean; done: number; total: number; lastError: string | null }

export interface Syncer {
  start(): Promise<SyncOutcome>;
  // Starts a sync (or joins the one running) and waits at most `ms` for it. null: still going.
  startAndWait(ms: number): Promise<SyncOutcome | null>;
  progress(): Promise<SyncProgress>;
}

export function createSyncer(rt: Runtime, o: { days?: number; clock?: Clock } = {}): Syncer {
  const days = o.days ?? DEFAULT_BACKFILL_DAYS;
  let running: Promise<SyncOutcome> | undefined;
  let lastError: string | null = null;

  async function run(): Promise<SyncOutcome> {
    // One sync at a time across processes: two servers must not both fetch the same 90 days.
    const lock = await tryLock(rt.syncLockPath, LOCK);
    if (!lock) {
      await rt.cache.refresh();
      return { ok: false, error: undefined, message: BUSY_MESSAGE, signedOut: false, busy: true };
    }
    try {
      await rt.cache.refresh(); // start from what other processes have saved
      const who = await rt.auth.restore();
      const data = createGarminData({
        authedFetch: (p) => rt.auth.authedFetch(p), displayName: who.displayName, cache: rt.cache,
        ...(who.method === "personalKey" ? { fetchers: personalFetchers } : {}), ...(o.clock ? { clock: o.clock } : {}),
      });
      let requests = 0;
      await data.planHistory({ days, now: rt.now() });
      if (await data.history({ days })) {
        const first = await data.syncHistory({ days });
        requests += first.requests;
        if (!first.ok) throw first.error;
      }
      if ((await rt.cache.getSyncState(SYNC_KEYS.lastSyncedDate)) !== null) {
        const recent = await data.syncRecent({ days, now: rt.now() });
        requests += recent.requests;
        if (!recent.ok) throw recent.error;
      }
      lastError = null;
      return { ok: true, requests };
    } catch (error) {
      const message = describeError(error);
      lastError = message;
      return { ok: false, error, message, signedOut: error instanceof Error && error.name === "NotSignedIn" };
    } finally {
      await rt.cache.flush();
      await lock.release();
    }
  }

  const start = (): Promise<SyncOutcome> => {
    if (!running) running = run().finally(() => { running = undefined; });
    return running;
  };
  return {
    start,
    async startAndWait(ms) {
      const job = start();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
      try { return await Promise.race([job, late]); } finally { clearTimeout(timer); }
    },
    async progress() {
      // The days of the first sync still owed are one range in sync_state (see the data README).
      const from = await rt.cache.getSyncState(SYNC_KEYS.historyFrom);
      const to = await rt.cache.getSyncState(SYNC_KEYS.historyTo);
      const owed = from && to && from <= to ? eachDate(from, to).length : 0;
      return { running: running !== undefined || (await held(rt.syncLockPath, LOCK.staleMs)), done: Math.max(0, days - owed), total: days, lastError };
    },
  };
}
