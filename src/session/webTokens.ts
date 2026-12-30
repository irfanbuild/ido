// Where the browser build keeps the Garmin session tokens: IndexedDB, or localStorage when the browser
// will not open IndexedDB, or memory (gone on reload) when it has neither. It has the shape of Expo
// SecureStore, so SecureStoreAdapter works over it. Unlike SecureStore nothing here is encrypted: the
// browser profile holds the tokens until Disconnect.
import type { SecureStoreLike } from "../garmin/auth/index.ts";
import type { KvStore } from "../web/idb.ts";

export interface LocalStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// Counts disconnects and changes of account across tabs. A tab holds the number it started with, or the
// one it took at its own sign-in or disconnect. Once another tab moves it on, this tab reads no tokens and writes none,
// so a refresh that was in flight cannot put tokens back after a disconnect.
export const GENERATION_KEY = "ido.generation";

export interface WebSecureStore extends SecureStoreLike {
  adopt(): Promise<void>; // before a sign-in: take the current number, change nothing
  newGeneration(): Promise<void>; // at a disconnect, or once someone else has signed in
}

// `local` may throw, as window.localStorage does when the browser blocks storage.
export function createWebSecureStore(openDb: () => Promise<KvStore>, local: () => LocalStorageLike | undefined): WebSecureStore {
  const memory = new Map<string, string>();
  let db: Promise<KvStore | null> | undefined;
  const database = (): Promise<KvStore | null> => (db ??= openDb().catch(() => null));
  const fallback = (): LocalStorageLike => {
    try {
      const store = local();
      if (store) return store;
    } catch { /* blocked: memory below */ }
    return { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v), removeItem: (k) => void memory.delete(k) };
  };
  const stored = async (): Promise<number> => {
    const idb = await database();
    return Number((idb ? await idb.get(GENERATION_KEY) : fallback().getItem(GENERATION_KEY)) ?? 0);
  };
  let first: Promise<number> | undefined;
  const mine = (): Promise<number> => (first ??= stored());
  return {
    async getItemAsync(key) {
      const own = await mine();
      const idb = await database();
      const value = idb ? await idb.get(key) : fallback().getItem(key);
      return typeof value === "string" && (await stored()) === own ? value : null;
    },
    async setItemAsync(key, value) {
      const own = await mine();
      const idb = await database();
      let written: boolean;
      if (idb) written = await idb.change(GENERATION_KEY, (now) => (Number(now ?? 0) === own ? { put: [[key, value]] } : null));
      else if ((written = (await stored()) === own)) fallback().setItem(key, value);
      if (!written) throw new Error("iDo was signed out in another tab.");
    },
    async deleteItemAsync(key) {
      const own = await mine();
      if ((await stored()) !== own) return; // those are another sign-in's tokens now
      fallback().removeItem(key); // also a copy written while IndexedDB would not open
      await (await database())?.change(GENERATION_KEY, (now) => (Number(now ?? 0) === own ? { remove: [key] } : null));
    },
    async adopt() {
      first = Promise.resolve(await stored());
    },
    async newGeneration() {
      const idb = await database();
      let next = 0;
      if (idb) await idb.change(GENERATION_KEY, (now) => { next = Number(now ?? 0) + 1; return { put: [[GENERATION_KEY, next]] }; });
      else {
        next = (await stored()) + 1;
        fallback().setItem(GENERATION_KEY, String(next));
      }
      first = Promise.resolve(next);
    },
  };
}
