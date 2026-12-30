import { fakeIndexedDb } from "../../web/__tests__/fakeIdb.ts";
import { openIdbStore } from "../../web/idb.ts";
import { IdbCache } from "../idbCache.ts";
import { cacheSuite } from "./cacheSuite.ts";

const open = async (idb = fakeIndexedDb()) => IdbCache.open(await openIdbStore("ido-cache", idb.factory));

cacheSuite("IndexedDB", () => open());

describe("IndexedDB cache persistence", () => {
  const day = { date: "2026-12-01" } as Parameters<IdbCache["upsertDailySummary"]>[0];
  const range = { from: "2026-01-01", to: "2026-12-31" };

  it("reads everything back after a reload", async () => {
    const idb = fakeIndexedDb();
    const first = await open(idb);
    await first.upsertActivities([{ id: 7, name: "Lift", startUtc: "2026-12-01T01:00:00Z", startLocal: "2026-12-01T09:00:00", type: "strength_training", durationSeconds: 60, calories: null, avgHeartRate: null }]);
    await first.replaceStrengthSets(7, [{ activityId: 7, order: 1, exerciseKey: "SQUAT", reps: 5, weightKg: 100, setType: "ACTIVE" }]);
    await first.upsertDailySummary(day);
    await first.setSyncState("last_synced_date", "2026-12-01");
    await first.setSyncState("gone", "x");
    await first.setSyncState("gone", null);

    const again = await open(idb);
    expect(await again.getStrengthSessions(range)).toEqual(await first.getStrengthSessions(range));
    expect((await again.getStrengthSessions(range))[0]?.sets).toHaveLength(1);
    expect(await again.getDailySummaries(range)).toHaveLength(1);
    expect(await again.getSyncState("last_synced_date")).toBe("2026-12-01");
    expect(await again.getSyncState("gone")).toBeNull();
  });

  it("clear empties the browser's store and the memory", async () => {
    const idb = fakeIndexedDb();
    const cache = await open(idb);
    await cache.upsertDailySummary(day);
    await cache.clear();
    expect(await cache.getDailySummaries(range)).toEqual([]);
    expect(await (await open(idb)).getDailySummaries(range)).toEqual([]);
  });

  it("does not claim a write the browser refused", async () => {
    const idb = fakeIndexedDb();
    const cache = await open(idb);
    idb.control.failWrites = true;
    await expect(cache.upsertDailySummary(day)).rejects.toThrow("aborted");
    expect(await cache.getDailySummaries(range)).toEqual([]);
  });
});
