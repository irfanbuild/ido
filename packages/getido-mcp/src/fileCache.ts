// The data cache on disk: the app's in-memory cache with the whole store saved to one JSON file (cache.json,
// mode 0600) after writes. Plain JSON, so it works on every Node the package supports (no node:sqlite).
// Ninety days of summaries and a few hundred activities are a few hundred kilobytes; reads never touch the disk.
//
// Several processes share the file (an assistant's server, another assistant's, a terminal). So a save is
// careful: nothing is written unless this process changed something; a file that has gone (logout in another
// terminal) is never recreated; and a file another process wrote since this one read it is merged with, not
// overwritten.
import { stat } from "node:fs/promises";
import { MemoryCache } from "../../../src/cache/memoryCache.ts";
import { SYNC_KEYS, type Cache } from "../../../src/cache/types.ts";
import type { Activity, DailySummary, DateRange, LastSync, StrengthSession, StrengthSet } from "../../../src/garmin/data/types.ts";
import { readJson, removeFile, writePrivate } from "./files.ts";

const VERSION = 1;
// Which file this is and what state it is in: replaced (new inode), rewritten (time) or resized, not the time alone.
const signatureOf = (path: string): Promise<string | null> => stat(path).then((s) => `${s.ino}:${s.mtimeMs}:${s.size}`, () => null);
const WIDE: DateRange = { from: "0000-01-01", to: "9999-12-31" };
interface Snapshot { version: number; activities: Activity[]; sets: Record<string, StrengthSet[]>; summaries: DailySummary[]; state: Record<string, string> }

// A write not yet saved, kept so it can be replayed on top of what another process saved meanwhile.
type Op =
  | { kind: "activities"; list: Activity[] }
  | { kind: "sets"; id: number; sets: StrengthSet[] }
  | { kind: "summary"; summary: DailySummary }
  | { kind: "state"; key: string; value: string | null };
// Where the sync has got to only moves forward, whoever wrote last.
const FORWARD = new Set<string>([SYNC_KEYS.lastSyncedDate, SYNC_KEYS.lastSyncAt]);

interface Store {
  memory: MemoryCache;
  activities: Map<number, Activity>; sets: Map<number, StrengthSet[]>; summaries: Map<string, DailySummary>; state: Map<string, string>;
}
const emptyStore = (): Store => ({ memory: new MemoryCache(), activities: new Map(), sets: new Map(), summaries: new Map(), state: new Map() });

async function apply(s: Store, op: Op, merging = false): Promise<void> {
  switch (op.kind) {
    case "activities": for (const a of op.list) s.activities.set(a.id, { ...a }); return s.memory.upsertActivities(op.list);
    case "sets": s.sets.set(op.id, op.sets.map((x) => ({ ...x }))); return s.memory.replaceStrengthSets(op.id, op.sets);
    case "summary": s.summaries.set(op.summary.date, { ...op.summary }); return s.memory.upsertDailySummary(op.summary);
    case "state": {
      const there = s.state.get(op.key);
      if (merging && FORWARD.has(op.key) && op.value !== null && there !== undefined && there > op.value) return;
      if (op.value === null) s.state.delete(op.key); else s.state.set(op.key, op.value);
      return s.memory.setSyncState(op.key, op.value);
    }
  }
}

export interface FileCacheOptions {
  delayMs?: number;
  // True when the sign-in this cache belongs to has been removed (logout in another process). Then nothing is written.
  signedOut?: () => Promise<boolean>;
}

export class FileCache implements Cache {
  private s: Store = emptyStore();
  private pending: Op[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<unknown> = Promise.resolve();
  private seen: string | null = null; // the file as this process last read or wrote it
  private path: string;
  private opts: FileCacheOptions;
  private constructor(path: string, opts: FileCacheOptions) { this.path = path; this.opts = opts; }

  // A missing, unreadable or newer file opens as an empty cache; the next sync fills it.
  static async open(path: string, delayMs?: number | FileCacheOptions): Promise<FileCache> {
    const cache = new FileCache(path, typeof delayMs === "object" ? delayMs : { ...(delayMs !== undefined ? { delayMs } : {}) });
    await cache.load();
    return cache;
  }

  private async readDisk(): Promise<{ store: Store; seen: string | null }> {
    const seen = await signatureOf(this.path);
    const saved = (await readJson(this.path)) as Partial<Snapshot> | null;
    const store = emptyStore();
    if (saved && saved.version === VERSION && Array.isArray(saved.activities) && Array.isArray(saved.summaries)) {
      await apply(store, { kind: "activities", list: saved.activities });
      for (const [id, sets] of Object.entries(saved.sets ?? {})) await apply(store, { kind: "sets", id: Number(id), sets });
      for (const summary of saved.summaries) await apply(store, { kind: "summary", summary });
      for (const [key, value] of Object.entries(saved.state ?? {})) if (typeof value === "string") await apply(store, { kind: "state", key, value });
    }
    return { store, seen };
  }

  // Reads the file into fresh structures and swaps them in only if nothing was written here meanwhile.
  private async load(): Promise<void> {
    const { store, seen } = await this.readDisk();
    if (this.pending.length > 0) return; // a write landed while the file was read: this process's copy is the newer one
    this.s = store; this.seen = seen;
  }

  private snapshot(): Snapshot {
    return {
      version: VERSION, activities: [...this.s.activities.values()], sets: Object.fromEntries(this.s.sets),
      summaries: [...this.s.summaries.values()], state: Object.fromEntries(this.s.state),
    };
  }

  private forget(): void {
    this.s = emptyStore(); this.pending = []; this.seen = null;
    if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined; }
  }

  // Another process (`getido-mcp sync` or `login` in a terminal while an assistant's server runs) may have written
  // the file since this one did, or removed it (logout). Follows either, unless this process has unsaved writes.
  async refresh(): Promise<void> {
    if (this.pending.length > 0) return;
    await this.saving;
    const now = await signatureOf(this.path);
    if (now === this.seen) return;
    if (now === null) this.forget(); // logged out elsewhere: hold nothing
    else await this.load();
  }

  private touch(op: Op): void {
    this.pending.push(op);
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => { this.timer = undefined; void this.flush().catch(() => undefined); }, this.opts.delayMs ?? 300);
    this.timer.unref?.();
  }

  // Saves what this process changed, if anything. Called at the end of every sync and when the process stops.
  flush(): Promise<void> {
    if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined; }
    const run = this.saving.then(() => this.save());
    this.saving = run.catch(() => undefined);
    return run;
  }

  private async save(): Promise<void> {
    if (this.pending.length === 0) return; // nothing of ours to say: never overwrite what is there
    const onDisk = await signatureOf(this.path);
    // Logged out in another process: the file is gone (or the sign-in is). Do not bring it back.
    if ((this.seen !== null && onDisk === null) || (await this.opts.signedOut?.())) { this.forget(); return; }
    if (onDisk !== this.seen) {
      // Someone else saved since this process read: start from theirs and put ours on top.
      const mine = this.pending;
      const { store } = await this.readDisk();
      for (const op of mine) await apply(store, op, true);
      this.s = store;
    }
    const written = this.pending.length;
    await writePrivate(this.path, JSON.stringify(this.snapshot()));
    this.seen = await signatureOf(this.path);
    this.pending.splice(0, written);
  }

  async upsertActivities(list: Activity[]): Promise<void> { const op: Op = { kind: "activities", list: list.map((a) => ({ ...a })) }; await apply(this.s, op); this.touch(op); }
  async replaceStrengthSets(id: number, sets: StrengthSet[]): Promise<void> { const op: Op = { kind: "sets", id, sets: sets.map((x) => ({ ...x })) }; await apply(this.s, op); this.touch(op); }
  async upsertDailySummary(summary: DailySummary): Promise<void> { const op: Op = { kind: "summary", summary: { ...summary } }; await apply(this.s, op); this.touch(op); }
  async setSyncState(key: string, value: string | null): Promise<void> { const op: Op = { kind: "state", key, value }; await apply(this.s, op); this.touch(op); }
  getSyncState(key: string): Promise<string | null> { return this.s.memory.getSyncState(key); }
  getActivities(range: DateRange): Promise<Activity[]> { return this.s.memory.getActivities(range); }
  getStrengthSessions(range: DateRange): Promise<StrengthSession[]> { return this.s.memory.getStrengthSessions(range); }
  getStrengthSessionsBatched(range: DateRange): Promise<StrengthSession[]> { return this.s.memory.getStrengthSessionsBatched(range); }
  getDailySummaries(range: DateRange): Promise<DailySummary[]> { return this.s.memory.getDailySummaries(range); }
  getLastSync(): Promise<LastSync> { return this.s.memory.getLastSync(); }

  // Logout: empty the store and delete the file.
  async clear(): Promise<void> {
    await this.saving;
    this.forget();
    await removeFile(this.path);
  }

  // What is held, for `status`.
  async counts(): Promise<{ days: number; activities: number; strengthSessions: number; first: string | null; last: string | null }> {
    const days = await this.getDailySummaries(WIDE);
    return {
      days: days.length, activities: this.s.activities.size, strengthSessions: (await this.getStrengthSessions(WIDE)).length,
      first: days[0]?.date ?? null, last: days.at(-1)?.date ?? null,
    };
  }
}
