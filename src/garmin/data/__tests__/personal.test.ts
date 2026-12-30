// The Personal API source: mappers over schema-derived fixtures (not real data) and the sync over it.
import { MemoryCache } from "../../../cache/index.ts";
import { dailySleep, hrvDailySummaries, summarizedActivity, userDailySummaries, userDailySummary } from "../personal/__fixtures__/schema.ts";
import { BLOCK_DAYS, personalFetchers } from "../personal/fetchers.ts";
import { hrvByDate, mapPersonalDay, sleepByDate, summariesByDate } from "../personal/mappers.ts";
import { eachDate } from "../dates.ts";
import { createGarminData } from "../sync.ts";

const D = "2026-12-02";
const fakeClock = { now: () => 0, sleep: async () => undefined };

it("maps a day's three parts into the cache type", () => {
  expect(mapPersonalDay(D, {
    summary: summariesByDate(userDailySummaries([D])).get(D),
    sleep: sleepByDate([dailySleep(D)]).get(D),
    hrv: hrvByDate(hrvDailySummaries([D])).get(D),
  })).toEqual({
    date: D, steps: 5000, stepGoal: 10000, restingHeartRate: 55, avgStress: 31, bodyBatteryHigh: 85, bodyBatteryLow: 10,
    sleepSeconds: 27000, sleepScore: 78, hrvLastNightAvg: 47, hrvStatus: "BALANCED",
    sleepStartUtc: "2026-12-01T23:00:00Z", sleepEndUtc: "2026-12-02T06:30:00Z",
    sleepStartLocal: "2026-12-01T23:00:00", sleepEndLocal: "2026-12-02T06:30:00",
    trainingReadiness: null, trainingReadinessLevel: null,
  });
});

it("reads sleep times sent as strings too", () => {
  const day = mapPersonalDay(D, { sleep: {
    sleepStartTimestampGMT: "2026-12-01T23:00:00.0", sleepEndTimestampGMT: String(Date.parse("2026-12-02T06:30:00Z")),
    sleepStartTimestampLocal: "2026-12-02T07:00:00+08:00", sleepEndTimestampLocal: "soon",
  } });
  expect(day).toMatchObject({ sleepStartUtc: "2026-12-01T23:00:00Z", sleepEndUtc: "2026-12-02T06:30:00Z", sleepStartLocal: "2026-12-02T07:00:00", sleepEndLocal: null });
});

it("gives null, never zero, for what is missing, unmeasured or oddly typed", () => {
  const blank = mapPersonalDay(D, {});
  expect(Object.entries(blank).filter(([k, v]) => k !== "date" && v !== null)).toEqual([]);
  expect(mapPersonalDay(D, { summary: { ...userDailySummary(D), includesWellnessData: false } })).toEqual(blank);
  expect(mapPersonalDay(D, { summary: { stress: { avgLevel: -1 }, movement: { steps: { value: "12" } } }, sleep: { sleepScores: null }, hrv: {} })).toEqual(blank);
  for (const odd of [null, "x", 4, [], { data: "no" }]) {
    expect(summariesByDate(odd).size + sleepByDate(odd).size + hrvByDate(odd).size).toBe(0);
  }
});

function fakeApi(activities: unknown[] = []) {
  const paths: string[] = [];
  const authedFetch = async (path: string): Promise<Response> => {
    paths.push(path);
    const u = new URL(path, "https://x");
    const json = (body: unknown) => new Response(JSON.stringify(body));
    const dates = () => eachDate(u.searchParams.get("startDate")!, u.searchParams.get("endDate")!);
    if (u.pathname === "/activitylist-service/activities/search/activities") return json(activities);
    if (u.pathname === "/usersummary-service/v2/dailysummaries") return json(userDailySummaries(dates()));
    if (u.pathname === "/sleep-service/sleep/dailySleepSummariesByDate") return json(dates().map(dailySleep));
    const hrv = /^\/hrv-service\/hrv\/daily\/([\d-]+)\/([\d-]+)$/.exec(u.pathname);
    if (hrv) return new Response(null, { status: 204 });
    throw new Error(`not a Personal API path this app uses: ${path}`);
  };
  return { paths, authedFetch };
}

it("syncs 90 days in the two passes with range calls only, and fetches no sets", async () => {
  const api = fakeApi([summarizedActivity(1, D)]);
  const cache = new MemoryCache();
  const data = createGarminData({ authedFetch: api.authedFetch, displayName: "made-up", fetchers: personalFetchers, cache, clock: fakeClock });
  const now = Date.parse(`${D}T12:00:00Z`);
  await data.planHistory({ days: 90, now });
  const since = (await data.history({ days: 90 }))!.recentFrom;
  expect(await data.syncHistory({ days: 90, since })).toEqual({ ok: true, requests: 4 }); // activities and one block of 9 days
  expect(await data.syncHistory({ days: 90 })).toEqual({ ok: true, requests: 1 + 3 * Math.ceil(81 / BLOCK_DAYS) });
  const days = await cache.getDailySummaries({ from: "0000-01-01", to: "9999-12-31" });
  expect(days).toHaveLength(90);
  expect(days.every((d) => d.steps === 5000 && d.sleepSeconds === 27000 && d.hrvLastNightAvg === null)).toBe(true);
  expect(await data.history({ days: 90 })).toBeNull();
  expect(await cache.getStrengthSessions({ from: D, to: D })).toEqual([{ activity: expect.objectContaining({ id: 1, type: "strength_training", avgHeartRate: 110 }), sets: [] }]);
  expect(api.paths.join()).not.toMatch(/exerciseSets|readiness|dailySleepData/);
  expect(api.paths[0]).toContain("limit=99");

  // A later refresh asks for its few days only.
  api.paths.length = 0;
  expect(await data.syncRecent({ now })).toMatchObject({ ok: true, requests: 4 });
  expect(api.paths[1]).toBe("/usersummary-service/v2/dailysummaries?startDate=2026-12-01&endDate=2026-12-02");
});

it("stops at the block that failed and keeps the days before it", async () => {
  const api = fakeApi();
  let summaries = 0;
  const cache = new MemoryCache();
  const data = createGarminData({
    authedFetch: async (p) => (p.startsWith("/usersummary-service") && ++summaries === 2 ? new Response("", { status: 500 }) : api.authedFetch(p)),
    displayName: "made-up", fetchers: personalFetchers, cache, clock: fakeClock,
  });
  const result = await data.syncRange({ from: "2026-10-01", to: D });
  expect(result).toMatchObject({ ok: false, notSynced: { from: "2026-10-08", to: D } });
  expect(await cache.getDailySummaries({ from: "2026-10-01", to: D })).toHaveLength(7);
});

it("takes Garmin's own day over another source's, whichever comes first", () => {
  const garmin = { ...userDailySummary(D), source: "GARMIN" };
  const fitbit = { ...userDailySummary(D), source: "fitbit", movement: { steps: { value: 1 } } };
  for (const data of [[fitbit, garmin], [garmin, fitbit]]) {
    expect(mapPersonalDay(D, { summary: summariesByDate({ data }).get(D) }).steps).toBe(5000);
  }
  expect(mapPersonalDay(D, { summary: summariesByDate({ data: [fitbit] }).get(D) }).steps).toBe(1);
});

it("a key re-sync keeps the Training Readiness cached from the Garmin sign-in", async () => {
  const api = fakeApi();
  const cache = new MemoryCache();
  await cache.upsertDailySummary({ ...mapPersonalDay(D, {}), trainingReadiness: 64, trainingReadinessLevel: "MODERATE", steps: 1 });
  const data = createGarminData({ authedFetch: api.authedFetch, displayName: "made-up", fetchers: personalFetchers, cache, clock: fakeClock });
  expect(await data.syncRange({ from: "2026-12-01", to: D })).toMatchObject({ ok: true });
  const [before, day] = await cache.getDailySummaries({ from: "2026-12-01", to: D });
  expect(day).toMatchObject({ trainingReadiness: 64, trainingReadinessLevel: "MODERATE", steps: 5000 });
  expect(before).toMatchObject({ trainingReadiness: null, trainingReadinessLevel: null });
});
