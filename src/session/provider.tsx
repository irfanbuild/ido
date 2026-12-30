import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import type { Session, SessionState } from "./session.ts";

const Ctx = createContext<Session | null>(null);

// Starts the session once (silent restore) and shares it with every screen.
export function SessionProvider({ session, children }: { session: Session; children: ReactNode }) {
  useEffect(() => { void session.start(); }, [session]);
  return <Ctx.Provider value={session}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession needs a SessionProvider");
  return s;
}
export function useSessionState(): SessionState {
  const s = useSession();
  return useSyncExternalStore(s.subscribe, () => s.state);
}
