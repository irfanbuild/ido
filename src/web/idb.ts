// A key-value view of one IndexedDB database, for the browser build (the token store and the cache).
// Every call is its own transaction and resolves once the browser has committed it.
export interface KvStore {
  get(key: string): Promise<unknown>; // undefined when the key is absent
  entries(): Promise<[string, unknown][]>;
  // Reads `key` and applies what `decide` makes of it in the same transaction, so nothing another tab
  // does can land in between. Resolves false when `decide` returns null and nothing was written.
  change(key: string, decide: (current: unknown) => Change | null): Promise<boolean>;
}

export interface Change {
  clear?: boolean; // first empties the database
  put?: [string, unknown][];
  remove?: string[];
}

const STORE = "kv";

// Rejects when the browser has no IndexedDB or refuses to open it, so the caller can fall back.
export async function openIdbStore(name: string, factory: IDBFactory | undefined = globalThis.indexedDB): Promise<KvStore> {
  if (!factory) throw new Error("This browser has no IndexedDB.");
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = factory.open(name, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  // `work` issues its requests at once; the returned getter is read after the commit.
  function tx<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      let result: () => T;
      t.oncomplete = () => resolve(result());
      t.onabort = () => reject(t.error);
      t.onerror = () => reject(t.error);
      result = work(t.objectStore(STORE));
    });
  }
  return {
    get: (key) => tx("readonly", (s) => { const r = s.get(key); return () => r.result as unknown; }),
    entries: () => tx("readonly", (s) => {
      const keys = s.getAllKeys();
      const values = s.getAll();
      return () => keys.result.map((k, i): [string, unknown] => [String(k), values.result[i] as unknown]);
    }),
    change: (key, decide) => tx("readwrite", (s) => {
      let applied = false;
      const read = s.get(key);
      read.onsuccess = () => {
        const change = decide(read.result as unknown);
        if (!change) return;
        applied = true;
        if (change.clear) s.clear();
        for (const [k, v] of change.put ?? []) s.put(v, k);
        for (const k of change.remove ?? []) s.delete(k);
      };
      return () => applied;
    }),
  };
}
