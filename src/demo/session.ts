// The session in demo mode: no Garmin, no SecureStore, no SQLite file. The cache is in memory and
// holds made-up data (data.ts), so `restore` always succeeds.
import { localDateOf } from "../garmin/data/dates.ts";
import { createSession, type Session } from "../session/session.ts";
import { applyDemoDay, DEMO_DAY_NAMES, DEMO_NAME, loadDemoCache } from "./data.ts";
import { previewOnboarding } from "./onboarding.ts";

export function createDemoSession(now: () => number = () => Date.now()): Session {
  const unreachable = async (): Promise<never> => { throw new Error("Demo mode does not talk to Garmin."); };
  const demo = createSession({
    auth: { login: unreachable, restore: async () => ({ displayName: DEMO_NAME }), logout: async () => undefined, authedFetch: unreachable },
    peekTokens: async () => null, now, demo: true, demoDays: { names: DEMO_DAY_NAMES, apply: applyDemoDay },
    async openCache() {
      const cache = await loadDemoCache(localDateOf(now()), new Date(now()).toISOString());
      return { cache, clear: async () => undefined };
    },
  });
  // Reached in demo mode only. Metro inlines the literal at bundle time.
  return process.env.EXPO_PUBLIC_ONBOARDING_PREVIEW === "1" ? previewOnboarding(demo) : demo;
}
