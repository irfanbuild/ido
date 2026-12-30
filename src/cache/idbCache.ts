// The browser build's cache: the in-memory cache, with every write saved to IndexedDB first and the
// whole store read back on open. Reads never touch IndexedDB.
import type { Activity, DailySummary, DateRange, LastSync, StrengthSession, StrengthSet } from "../garmin/data/types.ts";
import type { Change, KvStore } from "../web/idb.ts";
import { MemoryCache } from "./memoryCache.ts";
import type { Cache } from "./types.ts";

// The stored shapes are the data types as they are, with no migrations. A change that old records cannot
// satisfy needs a new database name (and the old one deleted); the next sync refills it.
export const CACHE_DB_NAME = "ido-cache-v1";

// Counts the wipes. A tab that read the store before the latest one may not write to it again, so another
// tab's sync cannot put deleted data back.
const EPOCH = "epoch";

export class IdbCache implements Cache {
  private memory = new MemoryCache();
  private store: KvStore;
  private epoch: unknown = 0;
  private constructor(store: KvStore) { this.store = store; }

  static async open(store: KvStore): Promise<IdbCache> {
    const cache = new IdbCache(store);
    await cache.reload();
    return cache;
  }

  // Reads the store again: what other tabs have written or wiped since.
  async reload(): Promise<void> {
    const memory = new MemoryCache();
    let epoch: unknown = 0;
    for (const [key, value] of await this.store.entries()) {
      if (key === EPOCH) { epoch = value; continue; }
      const id = key.slice(2);
      if (key.startsWith("a:")) await memory.upsertActivities([value as Activity]);
      else if (key.startsWith("s:")) await memory.replaceStrengthSets(Number(id), value as StrengthSet[]);
      else if (key.startsWith("d:")) await memory.upsertDailySummary(value as DailySummary);
      else if (key.startsWith("k:")) await memory.setSyncState(id, value as string);
    }
    this.memory = memory;
    this.epoch = epoch;
  }

  private async save(change: Change): Promise<void> {
    const saved = await this.store.change(EPOCH, (now) => ((now ?? 0) === this.epoch ? change : null));
    if (!saved) throw new Error("The data was deleted in another tab.");
  }

  async upsertActivities(list: Activity[]): Promise<void> {
    await this.save({ put: list.map((a): [string, unknown] => [`a:${a.id}`, a]) });
    await this.memory.upsertActivities(list);
  }
  async replaceStrengthSets(activityId: number, sets: StrengthSet[]): Promise<void> {
    await this.save({ put: [[`s:${activityId}`, sets]] });
    await this.memory.replaceStrengthSets(activityId, sets);
  }
  async upsertDailySummary(s: DailySummary): Promise<void> {
    await this.save({ put: [[`d:${s.date}`, s]] });
    await this.memory.upsertDailySummary(s);
  }
  async setSyncState(key: string, value: string | null): Promise<void> {
    await this.save(value === null ? { remove: [`k:${key}`] } : { put: [[`k:${key}`, value]] });
    await this.memory.setSyncState(key, value);
  }
  getSyncState(key: string): Promise<string | null> { return this.memory.getSyncState(key); }
  getActivities(range: DateRange): Promise<Activity[]> { return this.memory.getActivities(range); }
  getStrengthSessions(range: DateRange): Promise<StrengthSession[]> { return this.memory.getStrengthSessions(range); }
  getStrengthSessionsBatched(range: DateRange): Promise<StrengthSession[]> { return this.memory.getStrengthSessionsBatched(range); }
  getDailySummaries(range: DateRange): Promise<DailySummary[]> { return this.memory.getDailySummaries(range); }
  getLastSync(): Promise<LastSync> { return this.memory.getLastSync(); }

  // Disconnect, Delete all data and a sign-in by someone else.
  async clear(): Promise<void> {
    let next = 0;
    await this.store.change(EPOCH, (now) => {
      next = Number(now ?? 0) + 1;
      return { clear: true, put: [[EPOCH, next]] };
    });
    this.epoch = next;
    this.memory = new MemoryCache();
  }
}
