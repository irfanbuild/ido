// Dev only, for screenshots and tests: EXPO_PUBLIC_DEMO=1 with EXPO_PUBLIC_ONBOARDING_PREVIEW=1 starts
// the demo signed out, so the connect flow can be walked. Nothing is sent or stored and no credential is
// read: an email containing "error" shows the refused sign-in, any other one asks for a code, any code
// starts a made-up first sync, and the flow goes to the demo Today while the made-up history fills in.
import { addDays, localDateOf } from "../garmin/data/dates.ts";
import { DEFAULT_BACKFILL_DAYS, RECENT_DAYS } from "../garmin/data/index.ts";
import { CARD_DAYS, type Session, type SessionState } from "../session/session.ts";

export const PREVIEW_WAIT_MS = 1500; // "Signing in" and "Checking the code"
export const PREVIEW_DAY_MS = 700; // one synced day, about a minute for all 90
export const PREVIEW_HISTORY_DAY_MS = 2500; // as slow as the real backfill, so its states can be looked at
const PREVIEW_WORKOUTS = 4; // found in the made-up first days; the first step has the list still on its way

export function previewOnboarding(demo: Session): Session {
  let own: SessionState | null = { kind: "booting" }; // null once the demo session has taken over
  const listeners = new Set<() => void>();
  const notify = (): void => { for (const l of listeners) l(); };
  const set = (next: SessionState | null): void => { own = next; notify(); };
  const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
  demo.subscribe(() => { if (own === null) notify(); });
  const loadedSince = (): string | null => (own?.kind === "connected" && own.history ? addDays(localDateOf(Date.now()), 1 - own.history.done) : null);
  // Listed one by one: Babel's object spread would read the `state` getter once and freeze it.
  return {
    selectDemoDay: demo.selectDemoDay,
    demoDayNames: demo.demoDayNames, exportData: demo.exportData, syncNow: demo.syncNow, connectKey: demo.connectKey, resumeHistory: demo.resumeHistory, disconnect: demo.disconnect,
    get state(): SessionState { return own ?? demo.state; },
    // While the made-up history fills in, only the days "loaded" so far are there to read.
    async readRange(range) {
      const found = await demo.readRange(range);
      const since = loadedSince();
      return since === null ? found : { ...found, summaries: found.summaries.filter((x) => x.date >= since) };
    },
    async strengthSessions(range) {
      const found = await demo.strengthSessions(range);
      const since = loadedSince();
      return since === null ? found : found.filter((x) => (x.activity.startLocal ?? "") >= since);
    },
    subscribe(l: () => void): () => void { listeners.add(l); return () => void listeners.delete(l); },
    async start(): Promise<void> { set({ kind: "signedOut" }); },
    drop(): void {}, // another browser tab cannot sign out a preview
    async signIn({ username }): Promise<void> {
      if (own?.kind !== "signedOut") return;
      set({ kind: "signingIn", stage: "signIn" });
      await wait(PREVIEW_WAIT_MS);
      if (username.includes("error")) {
        const error = new Error("preview");
        error.name = "InvalidCredentials";
        set({ kind: "signedOut", error });
      } else set({ kind: "mfa" });
    },
    submitMfa(): void {
      if (own?.kind !== "mfa") return;
      set({ kind: "signingIn", stage: "code" });
      void (async () => {
        await wait(PREVIEW_WAIT_MS);
        await demo.start();
        const ready = demo.state;
        if (ready.kind !== "connected") return;
        // The first pass in the made-up first sync: today first, the workout list before any day, one day a step.
        const today = localDateOf(Date.now());
        const stored = new Map((await demo.readRange({ from: addDays(today, 1 - CARD_DAYS), to: today })).summaries.map((x) => [x.date, x]));
        const first = (done: number): SessionState => ({
          ...ready,
          history: { done, total: DEFAULT_BACKFILL_DAYS, running: true },
          firstSync: {
            done, total: RECENT_DAYS, workouts: done === 0 ? null : PREVIEW_WORKOUTS,
            cards: Array.from({ length: CARD_DAYS }, (_, i) => {
              const date = addDays(today, -i);
              return { date, loaded: i < done, sleepSeconds: i < done ? stored.get(date)?.sleepSeconds ?? null : null, steps: i < done ? stored.get(date)?.steps ?? null : null };
            }),
          },
        });
        for (let done = 0; done < RECENT_DAYS; done += 1) {
          set(first(done));
          await wait(PREVIEW_DAY_MS);
        }
        for (let done = RECENT_DAYS; done < DEFAULT_BACKFILL_DAYS; done += 1) {
          set({ ...ready, history: { done, total: DEFAULT_BACKFILL_DAYS, running: true } });
          await wait(PREVIEW_HISTORY_DAY_MS);
        }
        set(null);
      })();
    },
  };
}
