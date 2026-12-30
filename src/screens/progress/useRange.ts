// Month or 3 months, one choice for Progress and the lift opened from it (spec: they stay in step, and
// Back returns to the same period). Held per session, not stored: a new launch opens on 3 months.
import { useCallback, useSyncExternalStore } from "react";
import { useSession } from "../../session/provider.tsx";
import type { RangeChoice } from "../../strength/index.ts";

const chosen = new WeakMap<object, RangeChoice>();
const listeners = new Set<() => void>();
const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useRange(): [RangeChoice, (c: RangeChoice) => void] {
  const session = useSession();
  const choice = useSyncExternalStore(subscribe, () => chosen.get(session) ?? "quarter");
  const pick = useCallback((c: RangeChoice): void => { chosen.set(session, c); listeners.forEach((l) => { l(); }); }, [session]);
  return [choice, pick];
}
