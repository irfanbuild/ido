// Every cached strength session up to today, and how to judge it: badges need all of history.
import { useEffect, useState } from "react";
import { localDateOf } from "../../garmin/data/dates.ts";
import type { StrengthSession } from "../../garmin/data/types.ts";
import { useSession, useSessionState } from "../../session/provider.tsx";
import { ALL_HISTORY, learningText, rereadStep } from "../../today/index.ts";

export function useAllSessions(now: () => number) {
  const session = useSession();
  const state = useSessionState();
  const [sessions, setSessions] = useState<StrengthSession[] | null>(null);
  const [failed, setFailed] = useState(false);
  const connected = state.kind === "connected";
  const today = localDateOf(now());
  const syncedAt = state.kind === "connected" ? state.info.lastSyncAt : null;
  const filling = state.kind === "connected" ? state.history : undefined;
  const filled = rereadStep(filling);
  const waiting = learningText(filling, ALL_HISTORY) === null ? null : filling!; // dates and counts from part of the history would be wrong
  useEffect(() => {
    if (!connected) return;
    let live = true;
    session.strengthSessions({ from: "0000-01-01", to: today }).then((x) => { if (live) { setSessions(x); setFailed(false); } }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [session, connected, today, syncedAt, filled]);
  return { sessions, failed, today, waiting };
}
