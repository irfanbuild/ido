// The first sync through the session: Today opens after the first week, the backfill runs behind it, and a
// new start after a kill carries on. Real data code over fake fetchers and a fake clock.
import { MemoryCache } from "../../cache/index.ts";
import { Blocked, Network, NotSignedIn, RateLimited } from "../../garmin/auth/index.ts";
import { eachDate } from "../../garmin/data/dates.ts";
import { fakeClock, fakeGarmin, type FakeOptions } from "../../garmin/data/__fixtures__/fakeGarmin.ts";
import { createSession, RETRY_COOLDOWN_MS, type SessionState } from "../session.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z");
const FROM = "2026-09-04";
const newestFirst = (from: string, to: string) => eachDate(from, to).reverse();

// One "run of the app" over a cache that outlives it. Requests for days before `holdBefore` wait for release().
function app(cache: MemoryCache, o: { signedIn?: boolean; holdBefore?: string; fake?: FakeOptions; now?: number; at?: { now: number } } = {}) {
  const now = o.now ?? NOW;
  const clock = fakeClock(now);
  const fake = fakeGarmin(clock, o.fake);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  let signedIn = o.signedIn ?? false;
  const session = createSession({
    auth: {
      login: async () => { signedIn = true; return { displayName: "Test User" }; },
      restore: async () => { if (!signedIn) throw new NotSignedIn(); return { displayName: "Test User" }; },
      logout: async () => undefined,
      authedFetch: async (path) => {
        const date = /calendarDate=(\d{4}-\d{2}-\d{2})/.exec(path)?.[1];
        if (o.holdBefore && date && date < o.holdBefore) await gate;
        return fake.authedFetch(path);
      },
    },
    peekTokens: async () => null, now: () => o.at?.now ?? now, clock,
    openCache: async () => ({ cache, clear: async () => undefined }),
  });
  const log: SessionState[] = [];
  session.subscribe(() => log.push(session.state));
  const fetched = () => fake.calls.filter((c) => c.path.startsWith("/usersummary-service/")).map((c) => /\d{4}-\d{2}-\d{2}/.exec(c.path)![0]);
  return { session, log, fetched, release: () => release() };
}
const creds = { username: "me@example.com", password: "pw" };
const tick = () => new Promise((r) => setTimeout(r, 0));

it("opens Today when Garmin accepts, reports the first 9 days as they land, then counts up the backfill", async () => {
  const a = app(new MemoryCache(), { holdBefore: "2026-11-24" });
  await a.session.start();
  await a.session.signIn(creds); // resolves at Today, with the backfill still held
  await tick();
  // The tabs are up from the moment the account is accepted: no state between the form and Today holds a wait screen.
  const kinds = a.log.map((s) => s.kind).slice(1); // after the signed out of the start
  expect(kinds.slice(0, 3)).toEqual(["signingIn", "signingIn", "connected"]);
  expect(kinds.slice(2).every((k) => k === "connected")).toBe(true);
  const passes = a.log.flatMap((s) => (s.kind === "connected" && s.firstSync ? [s.firstSync] : []));
  // The workout list is asked for before the first day, so it reports once with no day in.
  expect(passes.map((p) => p.done)).toEqual([0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(passes[0]).toMatchObject({ total: 9, workouts: null });
  // The newest 5 days, newest first, each waiting until it lands.
  expect(passes[0]!.cards.map((c) => [c.date, c.loaded])).toEqual([["2026-12-02", false], ["2026-12-01", false], ["2026-11-30", false], ["2026-11-29", false], ["2026-11-28", false]]);
  expect(passes[1]!.workouts).toEqual(expect.any(Number));
  expect(passes[2]!.cards[0]).toMatchObject({ date: "2026-12-02", loaded: true, steps: 1002 });
  expect(passes[2]!.cards[1]).toMatchObject({ loaded: false, steps: null });
  expect(passes.at(-1)).toMatchObject({ done: 9, total: 9 });
  expect(passes.at(-1)!.cards.every((c) => c.loaded && c.steps !== null && c.sleepSeconds !== null)).toBe(true);
  expect(passes.some((p) => p.failed)).toBe(false);
  // The 90 day count moves with it, and Today keeps reading the cache on each day.
  expect(a.log.flatMap((s) => (s.kind === "connected" && s.firstSync && s.history ? [s.history.done] : []))).toEqual([0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(a.session.state).toMatchObject({ kind: "connected", history: { done: 9, total: 90, running: true } });
  expect(a.fetched()).toEqual(newestFirst("2026-11-24", "2026-12-02"));

  const done = a.session.resumeHistory(); // the run already going
  a.release();
  await done;
  const counts = a.log.flatMap((s) => (s.kind === "connected" && s.history ? [s.history.done] : []));
  expect(counts).toContain(39);
  expect(a.session.state).toMatchObject({ kind: "connected", info: { counts: { dailySummaries: 90 } } });
  expect(a.session.state).not.toHaveProperty("history");
  expect(a.session.state).not.toHaveProperty("firstSync"); // the panel is gone once the pass is in
  expect(a.fetched()).toEqual(newestFirst(FROM, "2026-12-02"));
});

it("after a kill mid backfill, the next start shows Today and fetches the missing days only", async () => {
  const cache = new MemoryCache();
  const first = app(cache, { holdBefore: "2026-10-20" });
  await first.session.start();
  await first.session.signIn(creds);
  while (first.fetched().at(-1) !== "2026-10-20") await tick();
  await tick(); // never released: this run is gone

  const next = app(cache, { signedIn: true });
  await next.session.start();
  expect(next.log.every((s) => s.kind === "connected" && s.firstSync === undefined)).toBe(true);
  await next.session.resumeHistory();
  expect(next.fetched()).toEqual(newestFirst(FROM, "2026-10-19"));
  expect(next.session.state).not.toHaveProperty("history");
});

it("after a kill in the first pass, the next start finishes it on Today, counting the days already in", async () => {
  const cache = new MemoryCache();
  const first = app(cache, { holdBefore: "2026-11-30" });
  await first.session.start();
  void first.session.signIn(creds);
  while (first.fetched().at(-1) !== "2026-11-30") await tick();
  await tick();

  const next = app(cache, { signedIn: true });
  await next.session.start();
  expect(next.log[0]).toMatchObject({ kind: "connected", firstSync: { done: 3, total: 9, workouts: expect.any(Number) } });
  expect(next.log[0]).toMatchObject({ firstSync: { cards: [{ date: "2026-12-02", loaded: true, steps: 1002 }, { loaded: true }, { loaded: true }, { loaded: false }, { loaded: false }] } });
  await next.session.resumeHistory();
  expect(next.fetched()).toEqual(newestFirst(FROM, "2026-11-29"));
});

it("after a kill in the first pass, a start on a later day also fetches the days since the plan", async () => {
  const cache = new MemoryCache();
  const first = app(cache, { holdBefore: "2026-11-30" });
  await first.session.start();
  void first.session.signIn(creds);
  while (first.fetched().at(-1) !== "2026-11-30") await tick();
  await tick();

  const next = app(cache, { signedIn: true, now: NOW + 3 * 86_400_000, holdBefore: "2026-11-24" });
  await next.session.start(); // at Today, with the backfill held
  await tick();
  // The rest of the first pass, then the new days with their overlap.
  expect(next.fetched().filter((d) => d >= "2026-11-24").sort()).toEqual([...eachDate("2026-11-24", "2026-11-29"), ...eachDate("2026-12-01", "2026-12-05")].sort());
  expect(await cache.getDailySummaries({ from: "2026-12-05", to: "2026-12-05" })).toHaveLength(1);
  expect(next.session.state).toMatchObject({ kind: "connected", history: { running: true } });
});

it("reads the cache again every 5 days of the backfill, while the count moves each day", async () => {
  const cache = new MemoryCache();
  const reads = jest.spyOn(cache, "getActivities");
  const a = app(cache, { holdBefore: "2026-11-24" });
  await a.session.start();
  await a.session.signIn(creds);
  await tick();
  reads.mockClear();
  a.release();
  await a.session.resumeHistory();
  const counts = a.log.flatMap((s) => (s.kind === "connected" && s.history ? [s.history.done] : []));
  expect([...new Set(counts.filter((n) => n >= 9))]).toEqual(Array.from({ length: 81 }, (_, i) => 9 + i)); // 9 to 89
  // cacheInfo at each fifth day (10 to 85) and once at the end. It reads every activity twice.
  expect(reads.mock.calls.filter(([r]) => r.from === "0000-01-01")).toHaveLength(17 * 2);
});

it("a backfill stopped by the network keeps Today, says so, and carries on when resumed", async () => {
  let down = true;
  const a = app(new MemoryCache(), { fake: { override: (p) => { if (down && p.includes("calendarDate=2026-11-01")) throw new Network(); return undefined; } } });
  await a.session.start();
  await a.session.signIn(creds);
  await a.session.resumeHistory();
  expect(a.session.state).toMatchObject({ kind: "connected", offline: true, syncError: expect.any(Network), history: { done: 31, running: false } });
  down = false;
  await a.session.resumeHistory();
  expect(a.session.state).not.toHaveProperty("history");
  expect(a.session.state).not.toHaveProperty("syncError");
});

describe("the first pass behind Today", () => {
  it("a day Garmin has nothing for lands as a card with nothing on it", async () => {
    const a = app(new MemoryCache(), { now: Date.parse("2026-10-14T12:00:00Z"), holdBefore: "2026-10-06" });
    await a.session.start();
    await a.session.signIn(creds); // the window is 10-06 to 10-14, and 10-10 has every field missing
    await tick();
    const passes = a.log.flatMap((s) => (s.kind === "connected" && s.firstSync ? [s.firstSync] : []));
    expect(passes.at(-1)!.cards.map((c) => [c.date, c.loaded, c.sleepSeconds === null, c.steps === null])).toEqual([
      ["2026-10-14", true, false, false], ["2026-10-13", true, false, false], ["2026-10-12", true, false, false], ["2026-10-11", true, false, false], ["2026-10-10", true, true, true],
    ]);
  });

  it("a stopped pass stays on Today as failed with the error, and Try again fetches only the days still owed", async () => {
    let down = true;
    const a = app(new MemoryCache(), { fake: { override: (p) => { if (down && p.includes("calendarDate=2026-11-28")) throw new Network(); return undefined; } } });
    await a.session.start();
    await a.session.signIn(creds);
    expect(a.session.state).toMatchObject({
      kind: "connected", offline: true, syncError: expect.any(Network),
      firstSync: { done: 4, total: 9, failed: true }, history: { running: false },
    });
    expect((a.session.state as { firstSync: { cards: { loaded: boolean }[] } }).firstSync.cards.map((c) => c.loaded)).toEqual([true, true, true, true, false]);
    down = false;
    await a.session.syncNow();
    await a.session.resumeHistory();
    expect(a.session.state).not.toHaveProperty("firstSync");
    expect(a.session.state).not.toHaveProperty("syncError");
    // Each day once, bar the one that failed and was asked for again.
    expect(a.fetched()).toEqual([...newestFirst(FROM, "2026-12-02").slice(0, 5), ...newestFirst(FROM, "2026-12-02").slice(4)]);
  });

  it("a refresh during the first pass joins it, and the backfill waits for it: no day is fetched twice", async () => {
    const a = app(new MemoryCache(), { holdBefore: "2026-11-30" });
    await a.session.start();
    const entering = a.session.signIn(creds);
    while (a.fetched().at(-1) !== "2026-11-30") await tick();
    await tick();
    expect(a.session.state).toMatchObject({ kind: "connected", firstSync: { done: 3 } });
    const refreshing = a.session.syncNow(); // a pull to refresh
    await a.session.resumeHistory(); // the app coming back to the front
    a.release();
    await Promise.all([entering, refreshing]);
    await a.session.resumeHistory();
    expect(a.fetched()).toEqual(newestFirst(FROM, "2026-12-02"));
  });

  it("signing in over saved days opens Today on them at once, with no first-sync panel", async () => {
    const cache = new MemoryCache();
    const first = app(cache);
    await first.session.start();
    await first.session.signIn(creds);
    await first.session.resumeHistory();

    const again = app(cache);
    await again.session.start();
    expect(again.session.state.kind).toBe("signedOut");
    await again.session.signIn(creds);
    expect(again.log.map((s) => s.kind).slice(1, 4)).toEqual(["signingIn", "signingIn", "connected"]);
    expect(again.log.every((s) => s.kind !== "connected" || s.firstSync === undefined)).toBe(true);
    expect(again.log[3]).toMatchObject({ info: { counts: { dailySummaries: 90 } } });
  });

  it("another tab signing out mid pass stops it, and nothing more is written", async () => {
    const cache = new MemoryCache();
    const a = app(cache, { holdBefore: "2026-11-30" });
    await a.session.start();
    void a.session.signIn(creds);
    while (a.fetched().at(-1) !== "2026-11-30") await tick();
    await tick();
    const stored = (await cache.getDailySummaries({ from: "2026-01-01", to: "2026-12-31" })).length;
    a.session.drop();
    a.release();
    await tick(); await tick();
    expect(a.session.state).toEqual({ kind: "signedOut" });
    expect((await cache.getDailySummaries({ from: "2026-01-01", to: "2026-12-31" })).length).toBe(stored);
  });

  it("the app coming back to the front carries a stopped first pass on from its panel, which ends gone", async () => {
    let down = true;
    const at = { now: NOW };
    const a = app(new MemoryCache(), { at, fake: { override: (p) => { if (down && p.includes("calendarDate=2026-11-28")) throw new Network(); return undefined; } } });
    await a.session.start();
    await a.session.signIn(creds);
    expect(a.session.state).toMatchObject({ firstSync: { failed: true } });
    down = false;
    at.now += RETRY_COOLDOWN_MS + 1;
    const before = a.log.length;
    const back = a.session.resumeHistory(); // what the Gate does when the app is active again
    await tick();
    expect(a.log.slice(before).some((s) => s.kind === "connected" && s.firstSync !== undefined && s.firstSync.failed !== true)).toBe(true); // the panel runs again
    await back;
    await a.session.resumeHistory();
    expect(a.session.state).not.toHaveProperty("firstSync");
    expect(a.session.state).not.toHaveProperty("syncError");
    expect(a.session.state).toMatchObject({ info: { counts: { dailySummaries: 90 } } });
  });

  it("an offline start with the first pass unfinished shows it as stopped with No connection, not an empty Today", async () => {
    const cache = new MemoryCache();
    const first = app(cache, { holdBefore: "2026-11-30" });
    await first.session.start();
    void first.session.signIn(creds);
    while (first.fetched().at(-1) !== "2026-11-30") await tick();
    await tick();

    const clock = fakeClock(NOW);
    const offline = createSession({
      auth: { login: async () => ({ displayName: "Test User" }), restore: async () => { throw new Network(); }, logout: async () => undefined, authedFetch: async () => { throw new Network(); } },
      peekTokens: async () => ({ displayName: "Test User" }), now: () => NOW, clock, openCache: async () => ({ cache, clear: async () => undefined }),
    });
    await offline.start();
    expect(offline.state).toMatchObject({ kind: "connected", offline: true, firstSync: { failed: true, done: 3, total: 9 } });
    expect((offline.state as { syncError: unknown }).syncError).toBeInstanceOf(Network);
  });

  it("an offline start with nothing owed is as before: connected and offline, no panel", async () => {
    const cache = new MemoryCache();
    const first = app(cache);
    await first.session.start();
    await first.session.signIn(creds);
    await first.session.resumeHistory();
    const offline = createSession({
      auth: { login: async () => ({ displayName: "Test User" }), restore: async () => { throw new Network(); }, logout: async () => undefined, authedFetch: async () => { throw new Network(); } },
      peekTokens: async () => ({ displayName: "Test User" }), now: () => NOW, clock: fakeClock(NOW), openCache: async () => ({ cache, clear: async () => undefined }),
    });
    await offline.start();
    expect(offline.state).toMatchObject({ kind: "connected", offline: true });
    expect(offline.state).not.toHaveProperty("firstSync");
    expect(offline.state).not.toHaveProperty("syncError");
  });

  it("coming back to the front within a minute of a failure does not try again; after a minute it does", async () => {
    let down = true;
    const at = { now: NOW };
    const a = app(new MemoryCache(), { at, fake: { override: (p) => { if (down && p.includes("calendarDate=2026-11-28")) throw new Network(); return undefined; } } });
    await a.session.start();
    await a.session.signIn(creds);
    down = false;
    const asked = a.fetched().length;
    at.now += RETRY_COOLDOWN_MS - 1; // tab switches in a row, all inside the minute
    for (let i = 0; i < 3; i++) await a.session.resumeHistory();
    expect(a.fetched()).toHaveLength(asked);
    expect(a.session.state).toMatchObject({ firstSync: { failed: true } });
    at.now += 2;
    await a.session.resumeHistory();
    await a.session.resumeHistory();
    expect(a.session.state).not.toHaveProperty("firstSync");
  });

  it.each([["RateLimited", new RateLimited()], ["Blocked", new Blocked()]])("a stop on %s is left to Try again: coming back to the front never reruns it, however long ago", async (_n, refusal) => {
    let down = true;
    const at = { now: NOW };
    const a = app(new MemoryCache(), { at, fake: { override: (p) => { if (down && p.includes("calendarDate=2026-11-28")) throw refusal; return undefined; } } });
    await a.session.start();
    await a.session.signIn(creds);
    expect(a.session.state).toMatchObject({ firstSync: { failed: true } });
    down = false;
    const asked = a.fetched().length;
    at.now += 60 * 60_000;
    await a.session.resumeHistory();
    expect(a.fetched()).toHaveLength(asked);
    expect(a.session.state).toMatchObject({ firstSync: { failed: true } });
    await a.session.syncNow(); // Try again
    await a.session.resumeHistory();
    expect(a.session.state).not.toHaveProperty("firstSync");
  });

  it("another tab signing in or out while an offline start reads the cache leaves that start with nothing to say", async () => {
    const cache = new MemoryCache();
    const first = app(cache, { holdBefore: "2026-11-30" });
    await first.session.start();
    void first.session.signIn(creds);
    while (first.fetched().at(-1) !== "2026-11-30") await tick();
    await tick();

    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const read = cache.getDailySummaries.bind(cache);
    let reading = false;
    jest.spyOn(cache, "getDailySummaries").mockImplementation(async (r) => { reading = true; await gate; return read(r); });
    const offline = createSession({
      auth: { login: async () => ({ displayName: "Test User" }), restore: async () => { throw new Network(); }, logout: async () => undefined, authedFetch: async () => { throw new Network(); } },
      peekTokens: async () => ({ displayName: "Test User" }), now: () => NOW, clock: fakeClock(NOW), openCache: async () => ({ cache, clear: async () => undefined }),
    });
    const log: SessionState[] = [];
    offline.subscribe(() => log.push(offline.state));
    const starting = offline.start();
    while (!reading) await tick();
    offline.drop(); // the other tab
    release();
    await starting;
    await tick();
    expect(offline.state).toEqual({ kind: "signedOut" });
    expect(log.some((s) => s.kind === "connected")).toBe(false);
  });
});
