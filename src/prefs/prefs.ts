// Small settings the user chooses, kept as JSON under a key. No React and no Expo here: the app binds a
// synchronous key-value store (native.ts), Jest and demo mode keep the values in memory.
export interface PrefKey<T> {
  name: string;
  fallback: T;
  is(value: unknown): value is T; // a stored value of another shape reads as the fallback
}

export interface Prefs {
  get<T>(key: PrefKey<T>): T; // the same object until the next set, so React can use it as a snapshot
  set<T>(key: PrefKey<T>, value: T): void;
  subscribe(listener: () => void): () => void;
}

export interface KeyValue {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
}

// A store that fails to read or write never breaks a screen: reads give the fallback, and a value
// that could not be written still applies until the app closes.
export function createPrefs(store: KeyValue): Prefs {
  const read = new Map<string, unknown>();
  const listeners = new Set<() => void>();
  return {
    get<T>(key: PrefKey<T>): T {
      if (!read.has(key.name)) {
        let value: unknown;
        try {
          const raw = store.getItemSync(key.name);
          value = raw === null ? undefined : JSON.parse(raw);
        } catch { value = undefined; }
        read.set(key.name, key.is(value) ? value : key.fallback);
      }
      return read.get(key.name) as T;
    },
    set<T>(key: PrefKey<T>, value: T): void {
      read.set(key.name, value);
      try { store.setItemSync(key.name, JSON.stringify(value)); } catch { /* kept in memory */ }
      for (const listener of listeners) listener();
    },
    subscribe(listener) { listeners.add(listener); return () => void listeners.delete(listener); },
  };
}

export function createMemoryPrefs(saved: Map<string, string> = new Map()): Prefs {
  return createPrefs({ getItemSync: (k) => saved.get(k) ?? null, setItemSync: (k, v) => void saved.set(k, v) });
}
