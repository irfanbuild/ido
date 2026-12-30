// The app's one state machine: boot (silent restore), sign in (with MFA), connected (the first sync runs
// behind Today with its progress), disconnect. No React and no Expo here, so Jest runs it in Node with a fake auth module.
// Screens render `state` and call the actions; nothing else talks to auth or the cache.
import type { Cache } from "../cache/index.ts";
import { Network, NotSignedIn, type Tokens } from "../garmin/auth/index.ts";
import { addDays, localDateOf, eachDate } from "../garmin/data/dates.ts";
import { createGarminData, DEFAULT_BACKFILL_DAYS, OVERLAP_DAYS, personalFetchers, type Clock, type GarminData, type History } from "../garmin/data/index.ts";
import type { Activity, DailySummary, DateRange, StrengthSession } from "../garmin/data/types.ts";
import { SYNC_KEYS } from "../cache/types.ts";
import { REREAD_EVERY } from "../today/learning.ts";
import { readCachedData, type CachedData } from "./exportData.ts";

// The two ways in: the Garmin sign-in, or a Personal API key. It decides which data source syncs.
export type ConnectionMethod = "garmin" | "personalKey";
export interface Who { displayName: string; method?: ConnectionMethod } // no method: the Garmin sign-in

// The slice of createGarminAuth this machine uses; the app's own is connection.ts.
export interface AuthPort {
  login(creds: { username: string; password: string }, getMfaCode?: () => Promise<string>): Promise<Who>;
  connectKey?(key: string): Promise<Who>;
  restore(): Promise<Who>;
  logout(): Promise<void>;
  authedFetch(path: string): Promise<Response>;
}
export interface CacheHandle { cache: Cache; clear(): Promise<void> }
export interface SessionDeps {
  auth: AuthPort;
  // The stored tokens, read only to learn the display name when the network is down at start.
  peekTokens(): Promise<(Pick<Tokens, "displayName"> & { method?: ConnectionMethod }) | null>;
  openCache(): Promise<CacheHandle>;
  now(): number;
  syncDays?: number;
  clock?: Clock; // paces Garmin requests; the real one unless a test says otherwise
  demo?: boolean; // made-up data: Today says so and offers no Disconnect
  // Demo only: the made-up days Today can show. `apply` rewrites the last days of the demo cache.
  demoDays?: { names: string[]; apply(name: string, cache: Cache, today: string): Promise<void> };
}

export interface CacheInfo { counts: { activities: number; strengthSets: number; dailySummaries: number }; lastSyncAt: string | null }
// The first sync as Today shows it: the first pass (the recent days, newest first) and what it has brought in.
// `cards` are the newest CARD_DAYS days of it with their sleep and steps once each has landed; `workouts` is how
// many were found, null until Garmin's workout list is in (it is asked for before the first day). `failed`: the
// run stopped on an error, which stays in `syncError`; Today offers another try.
export const CARD_DAYS = 5;
export const RETRY_COOLDOWN_MS = 60_000; // between the app's own reruns of a stopped first pass
export interface DayCard { date: string; loaded: boolean; sleepSeconds: number | null; steps: number | null }
export interface FirstSync { done: number; total: number; workouts: number | null; cards: DayCard[]; failed?: true }
const copyOf = (p: FirstSync): FirstSync => ({ ...p, cards: p.cards.map((c) => ({ ...c })) });
// The older days of the first sync not yet in. `running` is false when a run stopped on an error.
export interface HistoryState { done: number; total: number; running: boolean }
// What a sign in is waiting on: the password or key with Garmin, the code, then the account and saved data.
export type SignInStage = "signIn" | "key" | "code" | "account";
export type SessionState =
  | { kind: "booting" }
  // `error` is the typed error to explain (undefined on a first launch or after Disconnect). `removed` is
  // set after a disconnect: false when the saved history could not be deleted.
  | { kind: "signedOut"; error?: unknown; removed?: boolean }
  | { kind: "signingIn"; stage: SignInStage }
  | { kind: "mfa" }
  // Signed in. While the first pass of the first sync runs this is still `connected`: the tabs are up and
  // `firstSync` says what is in (the panel on Today), `history` counts all 90 days.
  | { kind: "connected"; displayName: string; method: ConnectionMethod; info: CacheInfo; syncError?: unknown; offline?: boolean; demo?: boolean; history?: HistoryState; firstSync?: FirstSync;
      // Disconnect could not remove the sign-in; `allLeft` when the saved data is still there as well.
      disconnectError?: "signInLeft" | "allLeft" };

const WIDE = { from: "0000-01-01", to: "9999-12-31" };
export async function cacheInfo(cache: Cache): Promise<CacheInfo> {
  const sessions = await cache.getStrengthSessions(WIDE);
  return {
    counts: {
      activities: (await cache.getActivities(WIDE)).length,
      strengthSets: sessions.reduce((n, s) => n + s.sets.length, 0),
      dailySummaries: (await cache.getDailySummaries(WIDE)).length,
    },
    lastSyncAt: (await cache.getLastSync()).lastSyncAt,
  };
}

export function createSession(deps: SessionDeps) {
  let state: SessionState = { kind: "booting" };
  let opening: Promise<CacheHandle> | undefined;
  let name = "";
  let method: ConnectionMethod = "garmin";
  let pendingMfa: ((code: string) => void) | undefined;
  // Moves on at each sign in and disconnect. A sync from an earlier one writes neither cache nor state.
  let generation = 0;
  const writes = new Set<Promise<unknown>>(); // cache writes under way, which a wipe waits for
  // One Garmin data instance per sign in, so a refresh and the backfill share one pacer.
  let dataOf: { generation: number; data: GarminData } | undefined;
  // The first pass under way (it fetches the days Today opens with; the backfill must not start beside it),
  // and the last progress it reported, kept so a stopped run can still be shown as stopped.
  let failedAt = Number.NEGATIVE_INFINITY; // when the last sync stopped on an error (`deps.now`)
  let first: { generation: number; running: boolean; progress?: FirstSync } | undefined;
  let backfill: { generation: number; done: Promise<void> } | undefined;
  let refresh: { generation: number; done: Promise<void> } | undefined; // the syncNow under way
  const listeners = new Set<() => void>();
  const set = (next: SessionState): void => { state = next; for (const l of listeners) l(); };
  // The promise is kept, so callers that arrive while it opens share it. A failed open is tried again.
  const cacheHandle = (): Promise<CacheHandle> => (opening ??= deps.openCache().catch((e: unknown) => { opening = undefined; throw e; }));

  // The cache as one sync sees it: writes are refused once it is stale.
  function guarded(cache: Cache, started: number): Cache {
    const write = (op: () => Promise<void>): Promise<void> => {
      if (started !== generation) return Promise.reject(new Error("This sync was left behind by a sign in or disconnect."));
      const p = op();
      const done = (): void => void writes.delete(p);
      writes.add(p);
      p.then(done, done);
      return p;
    };
    return {
      upsertActivities: (a) => write(() => cache.upsertActivities(a)),
      replaceStrengthSets: (id, s) => write(() => cache.replaceStrengthSets(id, s)),
      upsertDailySummary: (s) => write(() => cache.upsertDailySummary(s)),
      setSyncState: (key, value) => write(() => cache.setSyncState(key, value)),
      getSyncState: (k) => cache.getSyncState(k),
      getActivities: (r) => cache.getActivities(r),
      getStrengthSessions: (r) => cache.getStrengthSessions(r),
      getStrengthSessionsBatched: (r) => cache.getStrengthSessionsBatched(r),
      getDailySummaries: (r) => cache.getDailySummaries(r),
      getLastSync: () => cache.getLastSync(),
    };
  }

  async function dataFor(started: number): Promise<NonNullable<typeof dataOf>> {
    const { cache } = await cacheHandle();
    if (dataOf?.generation !== started) {
      dataOf = {
        generation: started,
        data: createGarminData({
          authedFetch: (p) => deps.auth.authedFetch(p), displayName: name, ...(deps.clock ? { clock: deps.clock } : {}),
          ...(method === "personalKey" ? { fetchers: personalFetchers } : {}),
          cache: guarded(cache, started),
        }),
      };
    }
    return dataOf;
  }
  const days = (): number => deps.syncDays ?? DEFAULT_BACKFILL_DAYS;

  // Where the first pass stands, read from the cache: the days an earlier run already brought in count again.
  async function firstProgress(pending: History): Promise<FirstSync> {
    const { cache } = await cacheHandle();
    const last = addDays(pending.from, pending.total - 1);
    const window = { from: pending.recentFrom, to: last };
    const stored = (await cache.getDailySummaries(window)).filter((s) => s.date > pending.to);
    const byDate = new Map(stored.map((s) => [s.date, s]));
    const newest = addDays(last, 1 - CARD_DAYS);
    const cards = eachDate(newest > window.from ? newest : window.from, last).reverse().map((date): DayCard => {
      const s = byDate.get(date);
      return { date, loaded: date > pending.to, sleepSeconds: s?.sleepSeconds ?? null, steps: s?.steps ?? null };
    });
    return { done: stored.length, total: eachDate(window.from, window.to).length, workouts: stored.length > 0 ? (await cache.getActivities(window)).length : null, cards };
  }

  // The first pass of the first sync: the planned recent days, newest first. Today is up from the first
  // moment (the tabs, with `firstSync` saying what is in) and each day that lands moves the progress.
  async function firstPass(started: number, pending: History): Promise<unknown> {
    const { data } = await dataFor(started);
    const progress = await firstProgress(pending);
    const startDone = progress.done;
    const own = { generation: started, running: true, progress };
    first = own;
    // The backfill's count, 90 days, moves with the first pass's.
    const show = (): void => {
      if (started !== generation || state.kind !== "connected") return;
      set({ ...state, history: { done: pending.done + progress.done - startDone, total: pending.total, running: true }, firstSync: copyOf(progress) });
    };
    try {
      await connected(undefined, undefined, started, progress);
      const result = await data.syncHistory({
        days: days(), since: pending.recentFrom,
        onActivities: (found) => { progress.workouts = found.length; show(); },
        onDay: (date, summary) => {
          progress.done += 1;
          const card = progress.cards.find((c) => c.date === date);
          if (card) Object.assign(card, { loaded: true, sleepSeconds: summary.sleepSeconds, steps: summary.steps });
          show();
        },
      });
      return result.ok ? undefined : result.error;
    } finally { own.running = false; }
  }

  // An offline start with the first pass unfinished: nothing can be fetched, so Today says so on its panel.
  async function stoppedFirstPass(started: number): Promise<boolean> {
    const owed = await (await dataFor(started)).data.history({ days: days() });
    if (!owed || owed.to < owed.recentFrom) return false;
    first = { generation: started, running: false, progress: await firstProgress(owed) };
    return true;
  }

  async function sync(started: number): Promise<unknown> {
    const own = await dataFor(started);
    const { data } = own;
    await data.planHistory({ days: days(), now: deps.now() });
    const owed = await data.history({ days: days() });
    // A backfill already running has these days in hand.
    if (owed && owed.to >= owed.recentFrom && backfill?.generation !== started) {
      const error = await firstPass(started, owed);
      // On a later day (a refresh, or a new start after a kill) go on to fetch the days since the plan was made.
      if (error !== undefined || addDays(owed.from, owed.total - 1) >= localDateOf(deps.now())) return error;
    }
    const { cache } = await cacheHandle();
    const last = await cache.getSyncState(SYNC_KEYS.lastSyncedDate);
    // Nothing of the first sync is in yet and its first pass is not owed: only the backfill is left.
    if (last === null) return undefined;
    // A sign in over saved days: Today opens on them while the recent days come in.
    if (started === generation && state.kind !== "connected") await connected(undefined, undefined, started);
    const result = await data.syncRecent({ days: days(), now: deps.now() });
    return result.ok ? undefined : result.error;
  }

  // `running`: the first pass is under way, so Today shows its progress. A stopped first pass (`syncError`
  // with the pass not complete) keeps its progress on show, as failed, for another try.
  async function connected(syncError?: unknown, offline?: boolean, started = generation, running?: FirstSync): Promise<void> {
    const { cache } = await cacheHandle();
    const info = await cacheInfo(cache);
    const owed = await (await dataFor(started)).data.history({ days: days() });
    if (started !== generation) return;
    const stopped = syncError !== undefined && first?.generation === started && first.progress && first.progress.done < first.progress.total ? first.progress : undefined;
    // Copies: the first pass goes on changing what it reported.
    const progress = running ?? stopped;
    const shown = progress ? { ...copyOf(progress), ...(running ? {} : { failed: true as const }) } : undefined;
    const history = owed ? { history: { done: owed.done, total: owed.total, running: running !== undefined || backfill?.generation === started } } : {};
    set({ kind: "connected", displayName: name, method, info, ...history, ...(shown ? { firstSync: shown } : {}), ...(syncError ? { syncError } : {}), ...(offline ? { offline } : {}), ...(deps.demo ? { demo: true } : {}) });
  }

  // After a sync: sign-in lost goes back to the form, anything else keeps what was saved.
  async function afterSync(error: unknown, started: number): Promise<void> {
    if (started !== generation) return;
    if (error !== undefined) failedAt = deps.now();
    if (error instanceof Error && error.name === "NotSignedIn") set({ kind: "signedOut", error });
    else await connected(error, error instanceof Network, started);
  }

  // Fills in the rest of the history behind Today. One run at a time; nothing to do once it is all in.
  function resumeHistory(): Promise<void> {
    if (state.kind !== "connected") return Promise.resolve();
    const started = generation;
    // The first pass fetches the newest days itself; the rest follows it (syncThenBackfill).
    if (first?.generation === started && first.running) return Promise.resolve();
    // A first pass that stopped is carried on from its own panel; the rest follows it (syncThenBackfill).
    // Not on a refusal (Garmin asked to be left alone: Try again is the person's call), and not within a minute of
    // the last failure, so switching browser tabs cannot hammer Garmin.
    if (state.firstSync?.failed) {
      const why = state.syncError instanceof Error ? state.syncError.name : "";
      if (why === "RateLimited" || why === "Blocked" || why === "HostNotAllowed" || deps.now() - failedAt < RETRY_COOLDOWN_MS) return Promise.resolve();
      return runSync(started);
    }
    if (backfill?.generation === started) return backfill.done;
    const run = { generation: started, done: Promise.resolve() };
    backfill = run;
    const finish = (): void => { if (backfill === run) backfill = undefined; };
    // Keeps what a refresh reported; a day arriving does not clear it.
    const update = async (): Promise<void> => {
      if (state.kind === "connected") await connected(state.syncError, state.offline, started);
    };
    // Each day moves the count. The cache is read again only every REREAD_EVERY days.
    const dayIn = async (data: GarminData): Promise<void> => {
      const owed = await data.history({ days: days() });
      if (!owed) return; // the end of the run reads it
      if (owed.done % REREAD_EVERY === 0) return update();
      if (started === generation && state.kind === "connected") set({ ...state, history: { done: owed.done, total: owed.total, running: true } });
    };
    run.done = (async () => {
      try {
        const { data } = await dataFor(started);
        if (!(await data.history({ days: days() }))) return;
        if (started !== generation || state.kind !== "connected") return;
        await connected(undefined, undefined, started);
        const result = await data.syncHistory({ days: days(), onDay: () => dayIn(data) });
        finish();
        if (result.ok) await update();
        else await afterSync(result.error, started);
      } catch (error) {
        finish();
        await afterSync(error, started);
      } finally { finish(); }
    })();
    return run.done;
  }

  // One sync, then whatever history is still owed, which is not waited for.
  async function syncThenBackfill(started: number): Promise<void> {
    let error: unknown;
    try { error = await sync(started); } catch (e) { error = e; }
    await afterSync(error, started);
    if (error === undefined && started === generation) void resumeHistory();
  }

  // One sync at a time: a call while one is running (a pull to refresh during the first sync) joins it.
  function runSync(started: number): Promise<void> {
    if (refresh?.generation === started) return refresh.done;
    const done = syncThenBackfill(started);
    const run = { generation: started, done };
    refresh = run;
    const clear = (): void => { if (refresh === run) refresh = undefined; };
    done.then(clear, clear);
    return done;
  }

  // Both ways in: from the sign-in form to the first sync, or back to the form with the typed error.
  async function enter(connect: () => Promise<Who>, fallback: ConnectionMethod): Promise<void> {
    if (state.kind !== "signedOut") return;
    const started = ++generation;
    set({ kind: "signingIn", stage: fallback === "personalKey" ? "key" : "signIn" });
    let who: Who;
    try {
      who = await connect();
    } catch (error) {
      if (started !== generation) return;
      pendingMfa = undefined;
      set({ kind: "signedOut", error });
      return;
    }
    if (started !== generation) return;
    name = who.displayName;
    method = who.method ?? fallback;
    set({ kind: "signingIn", stage: "account" });
    try {
      await runSync(started);
    } catch (error) {
      // The saved history could not be opened or read: say so, never leave the form waiting.
      if (started === generation && (state as SessionState).kind !== "connected") set({ kind: "signedOut", error });
    }
  }

  return {
    get state(): SessionState { return state; },
    subscribe(l: () => void): () => void { listeners.add(l); return () => void listeners.delete(l); },

    // App start: restore silently. Never leaves `booting`: a failure shows the form.
    async start(): Promise<void> {
      const started = generation;
      try {
        const restored = await deps.auth.restore();
        if (started !== generation) return;
        name = restored.displayName;
        method = restored.method ?? "garmin";
        const { data } = await dataFor(generation);
        const owed = await data.history({ days: days() });
        // Closed during the first pass: finish it on its screen. Otherwise Today, and the rest behind it.
        if (owed && owed.to >= owed.recentFrom) await runSync(generation);
        else { await connected(); void resumeHistory(); }
      } catch (error) {
        if (started !== generation) return;
        const saved = await deps.peekTokens().catch(() => null);
        if (error instanceof Network && saved) {
          name = saved.displayName; method = saved.method ?? "garmin";
          // With the first pass unfinished, say on its panel that it cannot go on, not "wear your watch".
          const owed = await stoppedFirstPass(started).catch(() => false);
          if (started !== generation) return; // another tab signed in or out while the cache was read
          failedAt = deps.now();
          await connected(owed ? error : undefined, true, started).catch(() => set({ kind: "signedOut" }));
        }
        // A refused key is dropped from the device, so it has nothing saved to show for itself: still say why.
        else set({ kind: "signedOut", ...(saved || (error instanceof NotSignedIn && error.via === "key") ? { error } : {}) });
      }
    },

    signIn(creds: { username: string; password: string }): Promise<void> {
      return enter(() => deps.auth.login(creds, () => new Promise<string>((resolve) => { pendingMfa = resolve; set({ kind: "mfa" }); })), "garmin");
    },
    // The other way in. The key goes to the auth port and is kept nowhere here.
    connectKey(key: string): Promise<void> {
      const connect = deps.auth.connectKey;
      return connect ? enter(() => connect(key), "personalKey") : Promise.resolve();
    },
    submitMfa(code: string): void {
      const resolve = pendingMfa;
      pendingMfa = undefined;
      if (state.kind === "mfa" && resolve) { set({ kind: "signingIn", stage: "code" }); resolve(code); }
    },

    // Read-only view for screens: the cached strength sessions of a local date range.
    async strengthSessions(range: DateRange): Promise<StrengthSession[]> {
      return (await cacheHandle()).cache.getStrengthSessionsBatched(range);
    },

    // Read-only view for Today: everything the cache holds for a date range.
    async readRange(range: DateRange): Promise<{ summaries: DailySummary[]; activities: Activity[]; sessions: StrengthSession[] }> {
      const { cache } = await cacheHandle();
      return { summaries: await cache.getDailySummaries(range), activities: await cache.getActivities(range), sessions: await cache.getStrengthSessionsBatched(range) };
    },

    // Everything cached, for "Export my data". No tokens (see exportData.ts).
    async exportData(): Promise<CachedData> {
      return readCachedData((await cacheHandle()).cache);
    },

    get demoDayNames(): string[] { return deps.demoDays?.names ?? []; },
    async selectDemoDay(name: string): Promise<void> {
      if (!deps.demoDays) return;
      await deps.demoDays.apply(name, (await cacheHandle()).cache, localDateOf(deps.now()));
    },

    // Home and More both offer it: a call while one is running joins it.
    syncNow(): Promise<void> {
      return state.kind === "connected" ? runSync(generation) : Promise.resolve();
    },

    // Picks up a backfill that stopped (the app was paused, the network dropped). Resolves when it ends.
    resumeHistory,

    // Another browser tab signed in or disconnected: stop here and write nothing more. Storage is left
    // alone, it is the other tab's now.
    drop(): void {
      generation += 1;
      pendingMfa = undefined;
      name = "";
      if (state.kind !== "signedOut") set({ kind: "signedOut" });
    },

    // Clears the tokens and the cache. Both are attempted even if one fails. If the tokens could not be
    // removed the user is still signed in, and is told so instead of being shown the sign-in form.
    async disconnect(): Promise<void> {
      generation += 1;
      let tokensLeft = false;
      try { await deps.auth.logout(); } catch { tokensLeft = true; }
      await Promise.allSettled([...writes]);
      let dataLeft = false;
      try { await (await cacheHandle()).clear(); } catch { dataLeft = true; }
      if (tokensLeft && state.kind === "connected") {
        const info = await cacheHandle().then(({ cache }) => cacheInfo(cache))
          .catch((): CacheInfo => ({ counts: { activities: 0, strengthSets: 0, dailySummaries: 0 }, lastSyncAt: null }));
        set({ kind: "connected", displayName: name, method, info, disconnectError: dataLeft ? "allLeft" : "signInLeft", ...(deps.demo ? { demo: true } : {}) });
        return;
      }
      name = "";
      set({ kind: "signedOut", removed: !dataLeft });
    },
  };
}
export type Session = ReturnType<typeof createSession>;
