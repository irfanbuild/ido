import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from "react";
import { createMemoryPrefs, type PrefKey, type Prefs } from "./prefs.ts";

// Without a provider (screen tests) the values live in memory.
const Ctx = createContext<Prefs>(createMemoryPrefs());

export function PrefsProvider({ prefs, children }: { prefs: Prefs; children: ReactNode }) {
  return <Ctx.Provider value={prefs}>{children}</Ctx.Provider>;
}

export function usePref<T>(key: PrefKey<T>): [T, (value: T) => void] {
  const prefs = useContext(Ctx);
  const value = useSyncExternalStore(prefs.subscribe, () => prefs.get(key));
  const set = useCallback((next: T) => prefs.set(key, next), [prefs, key]);
  return [value, set];
}
