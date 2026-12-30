// One suite, run against every Cache implementation.
import type { Cache } from "../types.ts";
import { SYNC_KEYS } from "../types.ts";
import { ownerFixture } from "../../strength/__fixtures__/sessions.ts";
import type { Activity, DailySummary, StrengthSet } from "../../garmin/data/types.ts";

const act = (id: number, local: string, type: string | null, over: Partial<Activity> = {}): Activity => ({
  id, name: null, startUtc: local ? `${local.slice(0, 10)}T10:00:00Z` : null, startLocal: local || null, type, durationSeconds: 60, calories: null, avgHeartRate: null, ...over,
});
const set = (activityId: number, order: number, over: Partial<StrengthSet> = {}): StrengthSet => ({ activityId, order, exerciseKey: "A/B", reps: 5, weightKg: 40, setType: "ACTIVE", ...over });
const day = (date: string, over: Partial<DailySummary> = {}): DailySummary => ({
  date, steps: 1, stepGoal: null, restingHeartRate: null, avgStress: null, bodyBatteryHigh: null, bodyBatteryLow: null, sleepSeconds: null, sleepScore: null, hrvLastNightAvg: null, hrvStatus: null,
  sleepStartUtc: null, sleepEndUtc: null, sleepStartLocal: null, sleepEndLocal: null, trainingReadiness: null, trainingReadinessLevel: null, ...over,
});

export function cacheSuite(name: string, make: () => Promise<Cache>): void {
  describe(`Cache: ${name}`, () => {
    let cache: Cache;
    beforeEach(async () => { cache = await make(); });

    it("reads activities by local date, inclusive, in start order", async () => {
      await cache.upsertActivities([act(3, "2026-09-06T08:00:00", "running"), act(1, "2026-09-04T08:00:00", "running"), act(2, "2026-09-05T23:30:00", null), act(9, "", null)]);
      expect((await cache.getActivities({ from: "2026-09-04", to: "2026-09-05" })).map((a) => a.id)).toEqual([1, 2]);
      expect((await cache.getActivities({ from: "2026-09-01", to: "2026-09-30" })).map((a) => a.id)).toEqual([1, 2, 3]);
    });
    it("upserts: the same write twice changes nothing, a changed write replaces", async () => {
      await cache.upsertActivities([act(1, "2026-09-04T08:00:00", "running", { calories: 100 })]);
      const once = await cache.getActivities({ from: "2026-09-04", to: "2026-09-04" });
      await cache.upsertActivities([act(1, "2026-09-04T08:00:00", "running", { calories: 100 })]);
      expect(await cache.getActivities({ from: "2026-09-04", to: "2026-09-04" })).toEqual(once);
      await cache.upsertActivities([act(1, "2026-09-04T08:00:00", "running", { calories: 120 })]);
      expect((await cache.getActivities({ from: "2026-09-04", to: "2026-09-04" }))).toEqual([act(1, "2026-09-04T08:00:00", "running", { calories: 120 })]);
    });
    it("returns strength sessions with their sets in order, nulls kept", async () => {
      await cache.upsertActivities([act(1, "2026-09-04T08:00:00", "strength_training"), act(2, "2026-09-04T09:00:00", "running"), act(3, "2026-09-05T08:00:00", "strength_training")]);
      await cache.replaceStrengthSets(1, [set(1, 1, { reps: null, weightKg: null }), set(1, 0)]);
      const sessions = await cache.getStrengthSessions({ from: "2026-09-04", to: "2026-09-05" });
      expect(sessions.map((s) => s.activity.id)).toEqual([1, 3]);
      expect(sessions[0]!.sets).toEqual([set(1, 0), set(1, 1, { reps: null, weightKg: null })]);
      expect(sessions[1]!.sets).toEqual([]);
    });
    it("replaces a session's sets", async () => {
      await cache.upsertActivities([act(1, "2026-09-04T08:00:00", "strength_training")]);
      await cache.replaceStrengthSets(1, [set(1, 0), set(1, 1)]);
      await cache.replaceStrengthSets(1, [set(1, 0, { weightKg: 50 })]);
      expect((await cache.getStrengthSessions({ from: "2026-09-04", to: "2026-09-04" }))[0]!.sets).toEqual([set(1, 0, { weightKg: 50 })]);
    });
    it("the batched read of strength sessions equals the one by one read, past one chunk of ids too", async () => {
      const many = Array.from({ length: 600 }, (_, i) => act(10_000 + i, "2026-12-20T08:00:00", "strength_training"));
      const fixtures = ownerFixture();
      await cache.upsertActivities([...fixtures.map((s) => s.activity), ...many, act(9_999, "2026-09-07T08:00:00", "running")]);
      for (const s of fixtures) await cache.replaceStrengthSets(s.activity.id, [...s.sets].reverse());
      await cache.replaceStrengthSets(10_599, [set(10_599, 1), set(10_599, 0)]);
      for (const range of [{ from: "0000-01-01", to: "9999-12-31" }, { from: "2026-10-01", to: "2026-10-31" }, { from: "2027-01-01", to: "2027-01-02" }]) {
        expect(await cache.getStrengthSessionsBatched(range)).toEqual(await cache.getStrengthSessions(range));
      }
      const all = await cache.getStrengthSessionsBatched({ from: "0000-01-01", to: "9999-12-31" });
      expect(all).toHaveLength(fixtures.length + many.length);
      expect(all.at(-1)!.sets).toEqual([set(10_599, 0), set(10_599, 1)]);
    });
    it("stores one daily summary per date, null stays null", async () => {
      await cache.upsertDailySummary(day("2026-09-05"));
      await cache.upsertDailySummary(day("2026-09-04", { steps: 10, hrvStatus: "BALANCED" }));
      await cache.upsertDailySummary(day("2026-09-04", { steps: 20 }));
      expect(await cache.getDailySummaries({ from: "2026-09-04", to: "2026-09-05" })).toEqual([day("2026-09-04", { steps: 20 }), day("2026-09-05")]);
      expect(await cache.getDailySummaries({ from: "2026-10-01", to: "2026-10-02" })).toEqual([]);
    });
    it("stores the activity name, the sleep window and Training Readiness, and null stays null", async () => {
      await cache.upsertActivities([act(1, "2026-09-04T08:00:00", "strength_training", { name: "Upper body A" }), act(2, "2026-09-04T09:00:00", "running")]);
      expect((await cache.getActivities({ from: "2026-09-04", to: "2026-09-04" })).map((a) => a.name)).toEqual(["Upper body A", null]);
      const full = day("2026-09-04", {
        sleepStartUtc: "2026-09-03T21:40:00Z", sleepEndUtc: "2026-09-04T05:50:00Z", sleepStartLocal: "2026-09-03T23:40:00", sleepEndLocal: "2026-09-04T07:50:00",
        trainingReadiness: 55, trainingReadinessLevel: "MODERATE",
      });
      await cache.upsertDailySummary(full);
      await cache.upsertDailySummary(day("2026-09-05"));
      expect(await cache.getDailySummaries({ from: "2026-09-04", to: "2026-09-05" })).toEqual([full, day("2026-09-05")]);
    });
    it("keeps sync state, and reports the last sync", async () => {
      expect(await cache.getLastSync()).toEqual({ lastSyncedDate: null, lastSyncAt: null, notSynced: null });
      await cache.setSyncState(SYNC_KEYS.lastSyncedDate, "2026-09-04");
      await cache.setSyncState(SYNC_KEYS.lastSyncedDate, "2026-09-05");
      await cache.setSyncState(SYNC_KEYS.lastSyncAt, "2026-09-06T00:00:00.000Z");
      await cache.setSyncState(SYNC_KEYS.notSyncedFrom, "2026-09-06");
      await cache.setSyncState(SYNC_KEYS.notSyncedTo, "2026-09-08");
      expect(await cache.getLastSync()).toEqual({ lastSyncedDate: "2026-09-05", lastSyncAt: "2026-09-06T00:00:00.000Z", notSynced: { from: "2026-09-06", to: "2026-09-08" } });
      await cache.setSyncState(SYNC_KEYS.notSyncedFrom, null);
      expect((await cache.getLastSync()).notSynced).toBeNull();
    });
  });
}
