// Just enough of IndexedDB for idb.ts: one object store per database, requests answered at once and
// the transaction committed on the next microtask. `failWrites` aborts every readwrite transaction.
export function fakeIndexedDb() {
  const databases = new Map<string, Map<string, unknown>>();
  const control = { failWrites: false };
  const factory = {
    open(name: string) {
      const isNew = !databases.has(name);
      const data = databases.get(name) ?? new Map<string, unknown>();
      databases.set(name, data);
      const request: Record<string, unknown> = {};
      request.result = {
        createObjectStore: () => undefined,
        transaction(_store: string, mode: string) {
          const staged = new Map(data);
          const t: Record<string, unknown> = { error: new Error("aborted") };
          const req = (result: unknown) => ({ result });
          const sorted = () => [...staged.keys()].sort();
          t.objectStore = () => ({
            get: (k: string) => {
              const result = structuredClone(staged.get(k));
              return { result, set onsuccess(run: () => void) { run(); } };
            },
            getAllKeys: () => req(sorted()),
            getAll: () => req(sorted().map((k) => structuredClone(staged.get(k)))),
            put: (v: unknown, k: string) => { staged.set(k, structuredClone(v)); },
            delete: (k: string) => { staged.delete(k); },
            clear: () => { staged.clear(); },
          });
          queueMicrotask(() => {
            if (mode === "readwrite" && control.failWrites) return (t.onabort as () => void)();
            data.clear();
            for (const [k, v] of staged) data.set(k, v);
            (t.oncomplete as () => void)();
          });
          return t;
        },
      };
      queueMicrotask(() => {
        if (isNew) (request.onupgradeneeded as () => void)();
        (request.onsuccess as () => void)();
      });
      return request;
    },
  };
  return { factory: factory as unknown as IDBFactory, databases, control };
}

export function fakeLocalStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}
