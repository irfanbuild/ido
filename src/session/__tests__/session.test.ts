// The connect flow with a fake auth module and a fake sync: success with and without MFA, every typed
// error, progress, silent restore, restore failure, offline restore, disconnect.
import { MemoryCache, SYNC_KEYS } from "../../cache/index.ts";
import { Blocked, HostNotAllowed, InvalidCredentials, MfaInvalid, Network, NotSignedIn, RateLimited } from "../../garmin/auth/index.ts";
import { addDays } from "../../garmin/data/dates.ts";
import { describeError, GENERIC_ERROR } from "../../screens/login/messages.ts";
import { createSession, type AuthPort, type SessionDeps, type SessionState } from "../session.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z");
let syncFails: unknown;
let syncSteps: (date: string) => void;

jest.mock("../../garmin/data/index.ts", () => ({
  ...jest.requireActual("../../garmin/data/index.ts"),
  createGarminData: (deps: { cache: MemoryCache; displayName: string }) => ({
    async syncRecent({ days, now }: { days: number; now: number }) {
      const to = new Date(now).toISOString().slice(0, 10);
      for (let i = days - 1; i >= 0; i--) {
        const date = addDays(to, -i);
        await deps.cache.upsertDailySummary({ date, steps: 1, stepGoal: null, restingHeartRate: null, avgStress: null, bodyBatteryHigh: null, bodyBatteryLow: null, sleepSeconds: null, sleepScore: null, hrvLastNightAvg: null, hrvStatus: null, sleepStartUtc: null, sleepEndUtc: null, sleepStartLocal: null, sleepEndLocal: null, trainingReadiness: null, trainingReadinessLevel: null });
        await deps.cache.setSyncState(SYNC_KEYS.lastSyncedDate, date);
        await deps.cache.setSyncState(SYNC_KEYS.lastSyncAt, new Date(now).toISOString());
        syncSteps(date);
        if (syncFails !== undefined && i === Math.floor(days / 2)) return { ok: false, error: syncFails, notSynced: { from: date, to }, requests: 0 };
      }
      return { ok: true, range: { from: addDays(to, 1 - days), to }, requests: 0 };
    },
    async syncHistory({ days, since, onDay }: { days: number; since?: string; onDay?: (date: string, summary: unknown) => unknown }) {
      const real = jest.requireActual("../../garmin/data/index.ts").createGarminData(deps);
      const pending = await real.history({ days });
      if (!pending) return { ok: true, requests: 0 };
      for (let date = pending.to, n = 1; date >= (since && since > pending.from ? since : pending.from); date = addDays(date, -1), n++) {
        const summary = { date, steps: 1, stepGoal: null, restingHeartRate: null, avgStress: null, bodyBatteryHigh: null, bodyBatteryLow: null, sleepSeconds: null, sleepScore: null, hrvLastNightAvg: null, hrvStatus: null, sleepStartUtc: null, sleepEndUtc: null, sleepStartLocal: null, sleepEndLocal: null, trainingReadiness: null, trainingReadinessLevel: null };
        await deps.cache.upsertDailySummary(summary);
        if ((await deps.cache.getSyncState(SYNC_KEYS.lastSyncedDate)) === null) await deps.cache.setSyncState(SYNC_KEYS.lastSyncedDate, date);
        await deps.cache.setSyncState(SYNC_KEYS.lastSyncAt, new Date(Date.parse("2026-12-02T12:00:00Z")).toISOString());
        const next = addDays(date, -1);
        await deps.cache.setSyncState(SYNC_KEYS.historyFrom, next < pending.from ? null : pending.from);
        await deps.cache.setSyncState(SYNC_KEYS.historyTo, next < pending.from ? null : next);
        syncSteps(date);
        await onDay?.(date, summary);
        if (syncFails !== undefined && n === Math.ceil(pending.total / 2)) return { ok: false, error: syncFails, requests: 0 };
      }
      return { ok: true, requests: 0 };
    },
    planHistory: (o: { days: number; now: number }) => jest.requireActual("../../garmin/data/index.ts").createGarminData(deps).planHistory(o),
    history: (o: { days: number }) => jest.requireActual("../../garmin/data/index.ts").createGarminData(deps).history(o),
  }),
}));

interface Fake { auth: AuthPort; tokens: { displayName: string } | null; cleared: number; logouts: number; cache: MemoryCache; deps: SessionDeps }
function fake(o: { login?: AuthPort["login"]; restore?: AuthPort["restore"]; tokens?: { displayName: string } | null; days?: number } = {}): Fake {
  const f: Fake = { tokens: o.tokens === undefined ? null : o.tokens, cleared: 0, logouts: 0, cache: new MemoryCache() } as unknown as Fake;
  f.auth = {
    login: o.login ?? (async () => { f.tokens = { displayName: "Test User" }; return { displayName: "Test User" }; }),
    restore: o.restore ?? (async () => { if (!f.tokens) throw new NotSignedIn(); return f.tokens; }),
    logout: async () => { f.logouts++; f.tokens = null; },
    authedFetch: async () => new Response("{}"),
  };
  f.deps = {
    auth: f.auth, peekTokens: async () => f.tokens, now: () => NOW, syncDays: o.days ?? 5,
    openCache: async () => ({ cache: f.cache, clear: async () => { f.cleared++; f.cache = new MemoryCache(); } }),
  };
  return f;
}
const creds = { username: "me@example.com", password: "pw" };
const kinds = (log: SessionState[]): string[] => log.map((s) => s.kind);
beforeEach(() => { syncFails = undefined; syncSteps = () => undefined; });

describe("sign in", () => {
  it("signs in without MFA, syncs with progress, and ends connected", async () => {
    const f = fake({ days: 5 });
    const s = createSession(f.deps);
    await s.start();
    expect(s.state).toEqual({ kind: "signedOut" });
    const log: SessionState[] = [];
    s.subscribe(() => log.push(s.state));
    await s.signIn(creds);
    // Garmin accepting the sign in puts the tabs up: from there it is `connected`, with the first sync's progress on it.
    expect(kinds(log)).toEqual(["signingIn", "signingIn", ...Array<string>(7).fill("connected")]);
    expect(log.flatMap((x) => (x.kind === "connected" && x.firstSync ? [x.firstSync] : []))).toMatchObject([0, 1, 2, 3, 4, 5].map((done) => ({ done, total: 5 })));
    expect(log[2]).toMatchObject({ kind: "connected", displayName: "Test User", method: "garmin", firstSync: { done: 0, total: 5 } });
    expect(log.at(-1)).not.toHaveProperty("firstSync");
    expect(s.state).toMatchObject({ kind: "connected", displayName: "Test User", info: { counts: { dailySummaries: 5 }, lastSyncAt: new Date(NOW).toISOString() } });
  });
  it("shows days done of the first pass on a first sync", async () => {
    const f = fake({ days: undefined });
    const s = createSession({ ...f.deps, syncDays: undefined });
    await s.start();
    let last: SessionState | undefined;
    s.subscribe(() => { if (s.state.kind === "connected" && s.state.firstSync) last = s.state; });
    await s.signIn(creds);
    expect(last).toMatchObject({ firstSync: { done: 9, total: 9 } });
  });
  it("asks for the MFA code when sign-in does, then continues", async () => {
    const f = fake({ login: async (_c, getCode) => { await getCode?.(); return { displayName: "Test User" }; } });
    const s = createSession(f.deps);
    await s.start();
    const done = s.signIn(creds);
    await new Promise((r) => setTimeout(r, 0));
    expect(s.state).toEqual({ kind: "mfa" });
    s.submitMfa("123456");
    expect(s.state).toEqual({ kind: "signingIn", stage: "code" });
    await done;
    expect(s.state.kind).toBe("connected");
  });
  it("hands the typed code to sign-in", async () => {
    let got = "";
    const f = fake({ login: async (_c, getCode) => { got = (await getCode?.()) ?? ""; return { displayName: "T" }; } });
    const s = createSession(f.deps);
    await s.start();
    const done = s.signIn(creds);
    await new Promise((r) => setTimeout(r, 0));
    s.submitMfa("654321");
    await done;
    expect(got).toBe("654321");
  });

  const loginErrors: [string, Error, RegExp][] = [
    ["InvalidCredentials", new InvalidCredentials(), /username or password/],
    ["MfaInvalid", new MfaInvalid(), /verification code/],
    ["NotSignedIn", new NotSignedIn(), /Sign in again/],
    ["RateLimited", new RateLimited(60), /Wait a while/],
    ["Network", new Network(), /Could not reach Garmin/],
    ["Blocked", new Blocked(), /Try again later.*not keep retrying/],
    ["HostNotAllowed", new HostNotAllowed(), /Try again later.*not keep retrying/],
  ];
  it.each(loginErrors)("%s leads back to the form with its message, once", async (_n, error, text) => {
    let calls = 0;
    const f = fake({ login: async () => { calls++; throw error; } });
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    expect(s.state).toEqual({ kind: "signedOut", error });
    expect(describeError(error)).toMatch(text);
    expect(calls).toBe(1);
  });
  it("words an unknown error generically and leaks nothing", () => {
    expect(describeError(new Error("secret-token-123"))).toBe(GENERIC_ERROR);
    for (const e of [new InvalidCredentials(), new Blocked(), new Network()]) expect(describeError(e)).not.toMatch(/https?:|token|password:/i);
  });

  it("keeps what a sync saved and shows the error when it stops midway", async () => {
    syncFails = new RateLimited();
    const f = fake({ days: 6 });
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    expect(s.state).toMatchObject({ kind: "connected", syncError: syncFails, info: { counts: { dailySummaries: 3 } } });
  });
  it("goes back to the form when sync finds the sign-in gone", async () => {
    syncFails = new NotSignedIn();
    const f = fake();
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    expect(s.state).toEqual({ kind: "signedOut", error: syncFails });
  });
  it("syncs again from Sync now", async () => {
    const f = fake({ days: 3 });
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    syncFails = new Network();
    await s.syncNow();
    expect(s.state).toMatchObject({ kind: "connected", syncError: syncFails });
    syncFails = undefined;
    await s.syncNow();
    expect(s.state.kind === "connected" && s.state.syncError).toBeFalsy();
  });
});

describe("Today support", () => {
  it("a refresh from a connected session never leaves the connected state, and a Network failure marks it offline", async () => {
    const f = fake({ days: 3, tokens: { displayName: "Test User" } });
    const s = createSession(f.deps);
    await s.start();
    const log: string[] = [];
    s.subscribe(() => log.push(s.state.kind));
    syncFails = new Network();
    await s.syncNow();
    expect(log.every((k) => k === "connected")).toBe(true);
    expect(s.state).toMatchObject({ kind: "connected", offline: true, syncError: syncFails });
  });
  it("readRange returns what the cache holds for the dates", async () => {
    const f = fake({ days: 3, tokens: { displayName: "Test User" } });
    const s = createSession(f.deps);
    await s.start();
    await s.syncNow();
    const r = await s.readRange({ from: addDays("2026-12-02", -1), to: "2026-12-02" });
    expect(r.summaries.map((x) => x.date)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(r.activities).toEqual([]);
    expect(r.sessions).toEqual([]);
    expect(s.demoDayNames).toEqual([]);
  });
});

describe("start", () => {
  it("restores silently: connected, no form, no sync", async () => {
    const f = fake({ tokens: { displayName: "Test User" } });
    let synced = false;
    syncSteps = () => { synced = true; };
    const s = createSession(f.deps);
    const log: string[] = [];
    s.subscribe(() => log.push(s.state.kind));
    expect(s.state.kind).toBe("booting");
    await s.start();
    expect(log).toEqual(["connected"]);
    expect(s.state).toMatchObject({ kind: "connected", displayName: "Test User" });
    expect(synced).toBe(false);
  });
  it("shows the form on a first launch, without an error", async () => {
    const s = createSession(fake().deps);
    await s.start();
    expect(s.state).toEqual({ kind: "signedOut" });
  });
  it("shows the form with a message when the saved sign-in no longer works", async () => {
    const error = new NotSignedIn();
    const s = createSession(fake({ tokens: { displayName: "T" }, restore: async () => { throw error; } }).deps);
    await s.start();
    expect(s.state).toEqual({ kind: "signedOut", error });
  });
  it("shows the form when restore breaks in any other way", async () => {
    const s = createSession(fake({ restore: async () => { throw new Error("boom"); } }).deps);
    await s.start();
    expect(s.state.kind).toBe("signedOut");
  });
  it("stays connected, offline, when the network is down and tokens are saved", async () => {
    const s = createSession(fake({ tokens: { displayName: "Test User" }, restore: async () => { throw new Network(); } }).deps);
    await s.start();
    expect(s.state).toMatchObject({ kind: "connected", displayName: "Test User", offline: true });
  });
  it("shows the form when the network is down and nothing is saved", async () => {
    const s = createSession(fake({ restore: async () => { throw new Network(); } }).deps);
    await s.start();
    expect(s.state.kind).toBe("signedOut");
  });
});

describe("disconnect", () => {
  it("clears the tokens and the cache and returns to the form", async () => {
    const f = fake({ days: 3 });
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    expect(f.tokens).not.toBeNull();
    await s.disconnect();
    expect(f.logouts).toBe(1);
    expect(f.cleared).toBe(1);
    expect(f.tokens).toBeNull();
    expect(s.state).toEqual({ kind: "signedOut", removed: true });
  });
  it("clears the cache even when logout fails", async () => {
    const f = fake();
    f.auth.logout = async () => { throw new Error("x"); };
    const s = createSession(f.deps);
    await s.start();
    await s.disconnect();
    expect(f.cleared).toBe(1);
    expect(s.state).toEqual({ kind: "signedOut", removed: true });
  });
  it("drops a sync that outlives it: nothing is written or shown after", async () => {
    const f = fake({ days: 3 });
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    const write = jest.spyOn(f.cache, "upsertDailySummary");
    let done: Promise<void> | undefined;
    syncSteps = () => { syncSteps = () => undefined; done = s.disconnect(); };
    await s.syncNow();
    await done;
    expect(s.state).toEqual({ kind: "signedOut", removed: true });
    expect(f.cleared).toBe(1);
    expect(write).toHaveBeenCalledTimes(1); // the day under way; the next two are refused
  });

  it("waits for a write that is under way, so it cannot land after the wipe", async () => {
    const f = fake({ days: 1 });
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    const order: string[] = [];
    let land: () => void = () => undefined;
    let begun: () => void = () => undefined;
    const writing = new Promise<void>((r) => { begun = r; });
    jest.spyOn(f.cache, "upsertDailySummary").mockImplementation(() => new Promise<void>((r) => { land = () => { order.push("write"); r(); }; begun(); }));
    f.deps.openCache = async () => ({ cache: f.cache, clear: async () => { order.push("clear"); } });
    const other = createSession(f.deps);
    await other.start();
    const syncing = other.syncNow();
    await writing;
    const gone = other.disconnect();
    await new Promise((r) => setTimeout(r, 0));
    expect(order).toEqual([]);
    land();
    await Promise.all([syncing, gone]);
    expect(order).toEqual(["write", "clear"]);
    expect(other.state).toEqual({ kind: "signedOut", removed: true });
  });

  // Holds the next sync at its first read of the cache until `release` is called.
  function holdNextSync(f: Fake): () => void {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const read = f.cache.getSyncState.bind(f.cache);
    jest.spyOn(f.cache, "getSyncState").mockImplementationOnce(async (k) => { await gate; return read(k); });
    return release;
  }

  it.each([
    ["a disconnect", async (s: ReturnType<typeof createSession>) => { await s.disconnect(); }],
    ["a lost sign in", async (s: ReturnType<typeof createSession>) => { syncFails = new NotSignedIn(); await s.syncNow(); syncFails = undefined; }],
  ])("a sync from before %s leaves the next sign in alone", async (_n, lose) => {
    const f = fake({ days: 3 });
    f.deps.openCache = async () => ({ cache: f.cache, clear: async () => undefined });
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    const release = holdNextSync(f);
    const old = s.syncNow();
    await lose(s);
    expect(s.state.kind).toBe("signedOut");
    await s.signIn(creds);
    const write = jest.spyOn(f.cache, "upsertDailySummary");
    const seen: SessionState[] = [];
    s.subscribe(() => seen.push(s.state));
    release();
    await old;
    expect(write).not.toHaveBeenCalled();
    expect(seen).toEqual([]);
    expect(s.state.kind).toBe("connected");
  });
});

describe("cache, other tabs and a failed disconnect", () => {
  it("opens the cache once however many callers arrive first, and tries again after a failed open", async () => {
    const f = fake({ tokens: { displayName: "Test User" } });
    const open = f.deps.openCache;
    let opens = 0;
    f.deps.openCache = async () => {
      opens++;
      await Promise.resolve();
      if (opens === 1) throw new Error("no storage");
      return open();
    };
    const s = createSession(f.deps);
    const range = { from: "2026-01-01", to: "2026-12-31" };
    await expect(s.readRange(range)).rejects.toThrow("no storage");
    await Promise.all([s.readRange(range), s.strengthSessions(range), s.readRange(range)]);
    expect(opens).toBe(2);
  });

  it("drop signs this tab out without touching tokens or data", async () => {
    const f = fake();
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    s.drop();
    expect(s.state).toEqual({ kind: "signedOut" });
    expect([f.logouts, f.cleared]).toEqual([0, 0]);
  });

  it("drop during a sign-in leaves it dropped", async () => {
    let finish = (): void => undefined;
    const f = fake({ login: () => new Promise((resolve) => { finish = () => resolve({ displayName: "Test User" }); }) });
    const s = createSession(f.deps);
    await s.start();
    const signing = s.signIn(creds);
    s.drop();
    finish();
    await signing;
    expect(s.state).toEqual({ kind: "signedOut" });
  });

  it("stays connected and says so when the tokens cannot be removed", async () => {
    const f = fake();
    f.auth.logout = async () => { throw new Error("storage refused"); };
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    await s.disconnect();
    expect(s.state).toMatchObject({ kind: "connected", disconnectError: "signInLeft" });
    expect(f.cleared).toBe(1);
  });

  it("says the data is still there too when the cache cannot be emptied", async () => {
    const f = fake();
    f.auth.logout = async () => { throw new Error("storage refused"); };
    f.deps.openCache = async () => ({ cache: f.cache, clear: async () => { throw new Error("no storage"); } });
    const s = createSession(f.deps);
    await s.start();
    await s.signIn(creds);
    await s.disconnect();
    expect(s.state).toMatchObject({ kind: "connected", disconnectError: "allLeft" });
  });

  it("does not reject when the cache never opens", async () => {
    const f = fake();
    f.auth.logout = async () => { throw new Error("storage refused"); };
    f.deps.openCache = async () => { throw new Error("no storage"); };
    const s = createSession(f.deps);
    await s.start();
    await expect(s.disconnect()).resolves.toBeUndefined();
  });

  it("stays signed in when the tokens cannot be removed during the first sync", async () => {
    const f = fake({ days: 5 });
    f.auth.logout = async () => { throw new Error("storage refused"); };
    const s = createSession(f.deps);
    await s.start();
    let leaving: Promise<void> | undefined;
    syncSteps = () => { if (s.state.kind === "connected" && s.state.firstSync) leaving ??= s.disconnect(); };
    await s.signIn(creds);
    await leaving;
    expect(s.state).toMatchObject({ kind: "connected", displayName: "Test User", disconnectError: "signInLeft" });
  });
});
