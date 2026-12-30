import { MemoryCache } from "../../../cache/memoryCache.ts";
import { NodeSqliteDriver } from "../../../cache/drivers/nodeSqlite.ts";
import { SqliteCache } from "../../../cache/sqliteCache.ts";
import type { Cache } from "../../../cache/types.ts";
import { migration001 } from "../../../cache/migrations/001_init.ts";
import { Blocked, NotSignedIn } from "../../auth/index.ts";
import { activityIdOf, fakeClock, fakeGarmin, json, MISSING_DAY, strengthDays, type FakeOptions } from "../__fixtures__/fakeGarmin.ts";
import { createGarminData, DEFAULT_BACKFILL_DAYS } from "../sync.ts";
import { MIN_REQUEST_GAP_MS, TooManyRequests } from "../requester.ts";
import type { DateRange } from "../types.ts";
import { eachDate } from "../dates.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z");
const ALL: DateRange = { from: "2026-01-01", to: "2026-12-31" };
const DAY_MS = 86_400_000;

const makers: [string, () => Promise<{ cache: Cache; close(): void }>][] = [
  ["in memory", async () => ({ cache: new MemoryCache(), close() {} })],
  ["SQLite in memory via NodeSqliteDriver", async () => { const d = new NodeSqliteDriver(); return { cache: await SqliteCache.open(d), close: () => d.close() }; }],
];

describe.each(makers)("syncRecent, %s", (_name, make) => {
  async function setup(o: FakeOptions = {}, cache?: Cache) {
    const made = cache ? { cache, close() {} } : await make();
    const clock = fakeClock(NOW);
    const fake = fakeGarmin(clock, o);
    const data = createGarminData({ authedFetch: fake.authedFetch, displayName: "Test User", cache: made.cache, clock });
    const snapshot = async () => JSON.stringify([await data.getActivities(ALL), await data.getStrengthSessions(ALL), await data.getDailySummaries(ALL), (await data.getLastSync()).lastSyncedDate]);
    return { ...made, clock, fake, data, snapshot };
  }
  const days = (calls: { path: string }[], prefix: string) => calls.filter((c) => c.path.startsWith(prefix)).map((c) => /\d{4}-\d{2}-\d{2}/.exec(c.path)![0]);

  it("backfills 90 days on the first run, paced one request at a time", async () => {
    const t = await setup();
    const r = await t.data.syncRecent({ now: NOW });
    expect(DEFAULT_BACKFILL_DAYS).toBe(90);
    expect(r).toMatchObject({ ok: true, range: { from: "2026-09-04", to: "2026-12-02" } });
    const lifts = strengthDays("2026-09-04", "2026-12-02").length;
    expect(r.requests).toBe(1 + 90 * 4 + lifts);
    expect(t.fake.calls).toHaveLength(r.requests);
    expect(await t.data.getDailySummaries(ALL)).toHaveLength(90);
    expect(await t.data.getStrengthSessions(ALL)).toHaveLength(lifts);
    expect(await t.data.getLastSync()).toEqual({ lastSyncedDate: "2026-12-02", lastSyncAt: new Date(t.clock.time).toISOString(), notSynced: null });
    expect(t.fake.maxInFlight).toBe(1);
    const starts = t.fake.calls.map((c) => c.at);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(MIN_REQUEST_GAP_MS);
    t.close();
  });

  it("changes nothing on a second run, and fetches only the overlap", async () => {
    const t = await setup();
    await t.data.syncRecent({ now: NOW });
    const before = await t.snapshot();
    t.fake.calls.length = 0;
    const r = await t.data.syncRecent({ now: NOW });
    expect(r.ok).toBe(true);
    expect(await t.snapshot()).toBe(before);
    expect(new Set(days(t.fake.calls, "/usersummary-service/"))).toEqual(new Set(["2026-12-01", "2026-12-02"]));
    expect(r.requests).toBeLessThan(10);
    t.close();
  });

  it("fetches only the new days plus the overlap on a later run", async () => {
    const t = await setup();
    await t.data.syncRecent({ now: NOW });
    t.fake.calls.length = 0;
    await t.data.syncRecent({ now: NOW + 3 * DAY_MS });
    expect(days(t.fake.calls, "/usersummary-service/")).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect((await t.data.getLastSync()).lastSyncedDate).toBe("2026-12-05");
    expect(await t.data.getDailySummaries(ALL)).toHaveLength(93);
    t.close();
  });

  it("stores missing fields as null, never zero", async () => {
    const t = await setup();
    await t.data.syncRange({ from: "2026-10-09", to: "2026-10-11" });
    const [, missing] = await t.data.getDailySummaries(ALL);
    expect(missing).toEqual({
      date: MISSING_DAY, steps: null, stepGoal: null, restingHeartRate: null, avgStress: null, bodyBatteryHigh: null, bodyBatteryLow: null,
      sleepSeconds: null, sleepScore: null, hrvLastNightAvg: null, hrvStatus: null,
      sleepStartUtc: null, sleepEndUtc: null, sleepStartLocal: null, sleepEndLocal: null, trainingReadiness: null, trainingReadinessLevel: null,
    });
    t.close();
  });

  it("stores the activity name, the sleep window and the morning Training Readiness, one readiness call per day", async () => {
    const t = await setup();
    await t.data.syncRange({ from: "2026-09-04", to: "2026-09-05" });
    const [a] = await t.data.getActivities(ALL);
    expect(a!.name).toBe("Upper body A");
    const [d] = await t.data.getDailySummaries(ALL);
    expect(d).toMatchObject({
      sleepStartUtc: "2026-09-03T21:40:00Z", sleepEndLocal: "2026-09-04T07:50:00", trainingReadiness: 55, trainingReadinessLevel: "MODERATE",
    });
    expect(days(t.fake.calls, "/metrics-service/metrics/trainingreadiness/")).toEqual(["2026-09-04", "2026-09-05"]);
    t.close();
  });

  it("converts and keys strength sets as mapped", async () => {
    const t = await setup();
    await t.data.syncRange({ from: "2026-09-04", to: "2026-09-04" });
    const [s] = await t.data.getStrengthSessions(ALL);
    expect(s!.activity.id).toBe(activityIdOf("2026-09-04"));
    expect(s!.sets.map((x) => [x.exerciseKey, x.weightKg])).toEqual([["BENCH_PRESS/DUMBBELL_BENCH_PRESS", 40], [null, null], ["BENCH_PRESS/BARBELL_BENCH_PRESS", 62.5], ["ROW/DUMBBELL_BENCH_PRESS", 40]]);
    t.close();
  });

  it("backs off on a 429 that clears, honouring retry-after", async () => {
    let seen = 0;
    const t = await setup({ override: (p) => (p.startsWith("/sleep-service/") && seen++ < 2 ? json({}, 429, { "retry-after": "7" }) : undefined) });
    const r = await t.data.syncRange({ from: "2026-09-10", to: "2026-09-11" });
    expect(r.ok).toBe(true);
    expect(t.clock.sleeps.filter((ms) => ms > MIN_REQUEST_GAP_MS)).toEqual([7000, 7000]);
    expect(await t.data.getDailySummaries(ALL)).toHaveLength(2);
    t.close();
  });

  it("uses a capped exponential delay without retry-after", async () => {
    let seen = 0;
    const t = await setup({ override: (p) => (p.startsWith("/hrv-service/") && seen++ < 2 ? json({}, 429) : undefined) });
    expect((await t.data.syncRange({ from: "2026-09-10", to: "2026-09-10" })).ok).toBe(true);
    expect(t.clock.sleeps.filter((ms) => ms >= 2000)).toEqual([2000, 4000]);
    t.close();
  });

  it("stops after 3 tries on a 429 that does not clear, keeping earlier days", async () => {
    const t = await setup({ override: (p) => (p.includes("2026-09-12") && p.startsWith("/usersummary-service/") ? json({}, 429) : undefined) });
    const r = await t.data.syncRange({ from: "2026-09-10", to: "2026-09-14" });
    expect(r).toMatchObject({ ok: false, notSynced: { from: "2026-09-12", to: "2026-09-14" } });
    expect(!r.ok && r.error).toBeInstanceOf(TooManyRequests);
    expect(t.fake.calls.filter((c) => c.path.includes("2026-09-12") && c.path.startsWith("/usersummary-service/"))).toHaveLength(3);
    expect((await t.data.getDailySummaries(ALL)).map((s) => s.date)).toEqual(["2026-09-10", "2026-09-11"]);
    expect(await t.data.getLastSync()).toMatchObject({ lastSyncedDate: "2026-09-11", notSynced: { from: "2026-09-12", to: "2026-09-14" } });
    // The next run starts again from the overlap and clears the marker.
    const again = createGarminData({ authedFetch: fakeGarmin(t.clock).authedFetch, displayName: "Test User", cache: t.cache, clock: t.clock });
    expect((await again.syncRange({ from: "2026-09-12", to: "2026-09-14" })).ok).toBe(true);
    expect(await t.data.getLastSync()).toMatchObject({ lastSyncedDate: "2026-09-14", notSynced: null });
    t.close();
  });

  it.each([["Blocked", () => new Blocked()], ["NotSignedIn", () => new NotSignedIn()]])("stops and returns %s without retrying", async (_n, err) => {
    const t = await setup({ override: (p) => { if (p.includes("2026-09-12") && p.startsWith("/sleep-service/")) throw err(); return undefined; } });
    const r = await t.data.syncRange({ from: "2026-09-10", to: "2026-09-14" });
    expect(r).toMatchObject({ ok: false, notSynced: { from: "2026-09-12", to: "2026-09-14" } });
    expect(!r.ok && r.error).toBeInstanceOf(err().constructor);
    expect(t.fake.calls.filter((c) => c.path.includes("2026-09-12") && c.path.startsWith("/sleep-service/"))).toHaveLength(1);
    expect(t.fake.calls.some((c) => c.path.includes("2026-09-13"))).toBe(false);
    expect((await t.data.getDailySummaries(ALL)).map((s) => s.date)).toEqual(["2026-09-10", "2026-09-11"]);
    t.close();
  });

  it("shares one pacer across concurrent and back-to-back syncs", async () => {
    const t = await setup();
    const [a, b] = await Promise.all([t.data.syncRange({ from: "2026-09-10", to: "2026-09-12" }), t.data.syncRange({ from: "2026-09-10", to: "2026-09-12" })]);
    await t.data.syncRange({ from: "2026-09-13", to: "2026-09-13" });
    expect(a.requests + b.requests).toBeGreaterThan(0);
    expect(t.fake.maxInFlight).toBe(1);
    const starts = t.fake.calls.map((c) => c.at);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(MIN_REQUEST_GAP_MS);
    t.close();
  });

  it("does not hide an unsynced hole behind a later successful range", async () => {
    let fail = true;
    const t = await setup({ override: (p) => { if (fail && p.includes("2026-09-12") && p.startsWith("/sleep-service/")) return new Response("x", { status: 500 }); return undefined; } });
    expect((await t.data.syncRange({ from: "2026-09-10", to: "2026-09-20" })).ok).toBe(false);
    expect((await t.data.syncRange({ from: "2026-09-19", to: "2026-09-20" })).ok).toBe(true);
    expect(await t.data.getLastSync()).toMatchObject({ lastSyncedDate: "2026-09-11", notSynced: { from: "2026-09-12", to: "2026-09-18" } });
    fail = false;
    expect((await t.data.syncRange({ from: "2026-09-12", to: "2026-09-18" })).ok).toBe(true);
    expect(await t.data.getLastSync()).toMatchObject({ lastSyncedDate: "2026-09-18", notSynced: null });
    t.close();
  });

  it("does not hide a hole when nothing was synced yet", async () => {
    let fail = true;
    const t = await setup({ override: (p) => { if (fail && p.includes("2026-09-10") && p.startsWith("/sleep-service/")) return new Response("x", { status: 500 }); return undefined; } });
    expect((await t.data.syncRange({ from: "2026-09-10", to: "2026-09-20" })).ok).toBe(false);
    expect((await t.data.syncRange({ from: "2026-09-19", to: "2026-09-20" })).ok).toBe(true);
    expect(await t.data.getLastSync()).toMatchObject({ lastSyncedDate: null, notSynced: { from: "2026-09-10", to: "2026-09-18" } });
    fail = false;
    expect((await t.data.syncRange({ from: "2026-09-10", to: "2026-09-18" })).ok).toBe(true);
    expect(await t.data.getLastSync()).toMatchObject({ lastSyncedDate: "2026-09-18", notSynced: null });
    t.close();
  });

  it("reads from the cache with the network off", async () => {
    const t = await setup();
    await t.data.syncRecent({ now: NOW });
    const offline = createGarminData({ authedFetch: () => { throw new Error("network is off"); }, displayName: "x", cache: t.cache, clock: t.clock });
    expect(await offline.getActivities({ from: "2026-11-01", to: "2026-12-02" })).not.toHaveLength(0);
    expect((await offline.getDailySummaries({ from: "2026-12-01", to: "2026-12-02" })).map((s) => s.steps)).toEqual([1001, 1002]);
    expect((await offline.getStrengthSessions(ALL))).toHaveLength(30);
    expect((await offline.getLastSync()).lastSyncedDate).toBe("2026-12-02");
    t.close();
  });
});

describe("a cache written by migration 001", () => {
  // The schema exactly as 001 shipped it, filled with rows that have none of the new fields.
  async function oldCache() {
    const driver = new NodeSqliteDriver();
    for (const sql of migration001) await driver.exec(sql);
    await driver.exec("PRAGMA user_version = 1");
    const lifts = strengthDays("2026-09-04", "2026-12-02");
    for (const id of lifts.map(activityIdOf)) {
      const d = String(id);
      const date = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
      await driver.run("INSERT INTO activities (id, start_utc, start_local, type, duration_s, calories, avg_hr) VALUES (?, ?, ?, 'strength_training', 3600.5, 410, 118)", [id, `${date}T17:30:00Z`, `${date}T19:30:00`]);
    }
    for (const date of ["2026-11-30", "2026-12-01", "2026-12-02"]) {
      await driver.run("INSERT INTO daily_summary (date, steps, sleep_seconds) VALUES (?, 5, 100)", [date]);
    }
    await driver.run("INSERT INTO sync_state (key, value) VALUES ('last_synced_date', '2026-12-02')");
    return driver;
  }
  const setup = async (driver: NodeSqliteDriver) => {
    const cache = await SqliteCache.open(driver); // runs 002 on the old file
    const clock = fakeClock(NOW);
    const fake = fakeGarmin(clock);
    return { cache, data: createGarminData({ authedFetch: fake.authedFetch, displayName: "Test User", cache, clock }) };
  };

  it("migrates without losing rows, and the new fields start as null", async () => {
    const driver = await oldCache();
    const { data } = await setup(driver);
    expect((await driver.all<{ user_version: number }>("PRAGMA user_version"))[0]!.user_version).toBe(2);
    const acts = await data.getActivities(ALL);
    expect(acts).toHaveLength(strengthDays("2026-09-04", "2026-12-02").length);
    expect(acts.every((a) => a.name === null && a.durationSeconds === 3600.5)).toBe(true);
    const [first] = await data.getDailySummaries({ from: "2026-11-30", to: "2026-11-30" });
    expect(first).toMatchObject({ steps: 5, sleepSeconds: 100, sleepStartUtc: null, sleepEndLocal: null, trainingReadiness: null, trainingReadinessLevel: null });
    driver.close();
  });

  it("backfills the new fields on the syncRecent overlap, and leaves older days alone", async () => {
    const driver = await oldCache();
    const { data } = await setup(driver);
    expect((await data.syncRecent({ now: NOW })).ok).toBe(true);
    const byDate = Object.fromEntries((await data.getDailySummaries(ALL)).map((s) => [s.date, s]));
    expect(byDate["2026-12-01"]).toMatchObject({ trainingReadiness: 55, sleepStartLocal: "2026-09-03T23:40:00" });
    expect(byDate["2026-12-02"]!.trainingReadinessLevel).toBe("MODERATE");
    expect(byDate["2026-11-30"]).toMatchObject({ steps: 5, trainingReadiness: null });
    const lifts = strengthDays("2026-12-01", "2026-12-02");
    const named = (await data.getActivities(ALL)).filter((a) => a.name !== null).map((a) => a.id);
    expect(named).toEqual(lifts.map(activityIdOf));
    driver.close();
  });

  it("backfills older days with syncRange", async () => {
    const driver = await oldCache();
    const { data } = await setup(driver);
    expect((await data.syncRange({ from: "2026-11-30", to: "2026-12-02" })).ok).toBe(true);
    const [d] = await data.getDailySummaries({ from: "2026-11-30", to: "2026-11-30" });
    expect(d).toMatchObject({ trainingReadiness: 55, sleepEndUtc: "2026-09-04T05:50:00Z" });
    driver.close();
  });
});

describe.each(makers)("the first sync, newest day first, %s", (_name, make) => {
  const FROM = "2026-09-04";
  const summaryDays = (calls: { path: string }[]) => calls.filter((c) => c.path.startsWith("/usersummary-service/")).map((c) => /\d{4}-\d{2}-\d{2}/.exec(c.path)![0]);
  const newestFirst = (from: string, to: string) => eachDate(from, to).reverse();
  async function setup() {
    const made = await make();
    const clock = fakeClock(NOW);
    const open = (o: FakeOptions = {}) => {
      const fake = fakeGarmin(clock, o);
      return { fake, data: createGarminData({ authedFetch: fake.authedFetch, displayName: "Test User", cache: made.cache, clock }) };
    };
    return { ...made, open };
  }
  // The app going away: the request for `date` never comes back with an answer.
  const dies = (date: string): FakeOptions => ({ override: (p) => { if (p.startsWith("/usersummary-service/") && p.includes(date)) throw new Error("killed"); return undefined; } });

  it("fetches the last 9 days first, today first, then the rest back to 90", async () => {
    const t = await setup();
    const { data, fake } = t.open();
    await data.planHistory({ now: NOW });
    expect(await data.history()).toEqual({ from: FROM, to: "2026-12-02", recentFrom: "2026-11-24", done: 0, total: 90 });
    const seen: string[] = [];
    expect(await data.syncHistory({ since: "2026-11-24", onDay: (d) => { seen.push(d); } })).toMatchObject({ ok: true });
    expect(seen).toEqual(newestFirst("2026-11-24", "2026-12-02"));
    expect(summaryDays(fake.calls)).toEqual(seen);
    expect(await data.history()).toMatchObject({ from: FROM, to: "2026-11-23", done: 9 });
    expect(await data.getLastSync()).toMatchObject({ lastSyncedDate: "2026-12-02", notSynced: { from: FROM, to: "2026-11-23" } });
    fake.calls.length = 0;
    await data.syncHistory();
    expect(summaryDays(fake.calls)).toEqual(newestFirst(FROM, "2026-11-23"));
    expect(await data.history()).toBeNull();
    expect(await data.getLastSync()).toMatchObject({ lastSyncedDate: "2026-12-02", notSynced: null });
    expect(await data.getDailySummaries(ALL)).toHaveLength(90);
    expect(await data.getStrengthSessions(ALL)).toHaveLength(strengthDays(FROM, "2026-12-02").length);
    expect((await data.getStrengthSessions(ALL)).every((s) => s.sets.length > 0)).toBe(true);
    t.close();
  });

  it.each([["in the first week", "2026-11-29"], ["mid backfill", "2026-10-20"]])("resumes after being killed %s with the missing days only", async (_n, date) => {
    const t = await setup();
    const first = t.open(dies(date));
    await first.data.planHistory({ now: NOW });
    expect((await first.data.syncHistory()).ok).toBe(false);
    const next = t.open();
    await next.data.planHistory({ now: NOW + DAY_MS }); // already planned: nothing changes
    expect(await next.data.history()).toMatchObject({ from: FROM, to: date });
    await next.data.syncHistory();
    expect(summaryDays(next.fake.calls)).toEqual(newestFirst(FROM, date));
    const before = summaryDays(first.fake.calls).filter((d) => d !== date);
    expect([...before, ...summaryDays(next.fake.calls)]).toEqual(newestFirst(FROM, "2026-12-02"));
    expect(await next.data.getDailySummaries(ALL)).toHaveLength(90);
    expect(await next.data.getLastSync()).toMatchObject({ lastSyncedDate: "2026-12-02", notSynced: null });
    t.close();
  });

  it("a refresh during the backfill fetches new days and the overlap, never an owed one", async () => {
    const t = await setup();
    const { data, fake } = t.open();
    await data.planHistory({ now: NOW });
    await data.syncHistory({ since: "2026-12-02" }); // only today is in
    fake.calls.length = 0;
    expect((await data.syncRecent({ now: NOW + DAY_MS })).ok).toBe(true);
    expect(summaryDays(fake.calls)).toEqual(["2026-12-02", "2026-12-03"]);
    expect(await data.history()).toMatchObject({ from: FROM, to: "2026-12-01" });
    expect((await data.getLastSync()).lastSyncedDate).toBe("2026-12-03");
    t.close();
  });

  it("two runs at once never fetch a day twice, and a synced cache plans nothing", async () => {
    const t = await setup();
    const { data, fake } = t.open();
    await data.planHistory({ now: NOW });
    await Promise.all([data.syncHistory({ since: "2026-11-26" }), data.syncHistory()]);
    expect(summaryDays(fake.calls)).toEqual(newestFirst(FROM, "2026-12-02"));
    await data.planHistory({ now: NOW + DAY_MS });
    expect(await data.history()).toBeNull();
    t.close();
  });
});
