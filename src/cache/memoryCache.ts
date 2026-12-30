import type { Activity, DailySummary, DateRange, LastSync, StrengthSession, StrengthSet } from "../garmin/data/types.ts";
import { readLastSync } from "./sqliteCache.ts";
import { STRENGTH_TYPE, type Cache } from "./types.ts";

const within = (date: string | null | undefined, r: DateRange): boolean => date != null && date >= r.from && date <= r.to;

export class MemoryCache implements Cache {
  private activities = new Map<number, Activity>();
  private sets = new Map<number, StrengthSet[]>();
  private summaries = new Map<string, DailySummary>();
  private state = new Map<string, string>();

  async upsertActivities(list: Activity[]): Promise<void> { for (const a of list) this.activities.set(a.id, { ...a }); }
  async replaceStrengthSets(activityId: number, sets: StrengthSet[]): Promise<void> { this.sets.set(activityId, sets.map((s) => ({ ...s }))); }
  async upsertDailySummary(s: DailySummary): Promise<void> { this.summaries.set(s.date, { ...s }); }
  async setSyncState(key: string, value: string | null): Promise<void> { if (value === null) this.state.delete(key); else this.state.set(key, value); }
  async getSyncState(key: string): Promise<string | null> { return this.state.get(key) ?? null; }

  async getActivities(range: DateRange): Promise<Activity[]> {
    return [...this.activities.values()].filter((a) => within(a.startLocal?.slice(0, 10), range))
      .sort((a, b) => (a.startUtc ?? "").localeCompare(b.startUtc ?? "") || a.id - b.id).map((a) => ({ ...a }));
  }
  async getStrengthSessions(range: DateRange): Promise<StrengthSession[]> {
    return (await this.getActivities(range)).filter((a) => a.type === STRENGTH_TYPE)
      .map((activity) => ({ activity, sets: (this.sets.get(activity.id) ?? []).map((s) => ({ ...s })).sort((a, b) => a.order - b.order) }));
  }
  getStrengthSessionsBatched(range: DateRange): Promise<StrengthSession[]> { return this.getStrengthSessions(range); }
  async getDailySummaries(range: DateRange): Promise<DailySummary[]> {
    return [...this.summaries.values()].filter((s) => within(s.date, range)).sort((a, b) => a.date.localeCompare(b.date)).map((s) => ({ ...s }));
  }
  getLastSync(): Promise<LastSync> { return readLastSync((k) => this.getSyncState(k)); }
}
