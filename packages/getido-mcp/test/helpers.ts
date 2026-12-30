// Shared by the tests: a temp config folder, a cache filled from the app's made-up demo data, and a fake
// Garmin that answers at the HTTP level (sign-in pages and token exchange from the app's own sign-in fixture,
// data calls from its data fixture), so the real sign-in, sync and file code run unchanged.
// The tests say "Sun 27 Dec" and read local dates: pin the zone, whatever the runner's, before any date is made.
process.env.TZ = "Asia/Kuala_Lumpur";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { applyDemoDay, loadDemoCache } from "../../../src/demo/data.ts";
import { fakeGarmin as fakeSignIn } from "../../../src/garmin/auth/__fixtures__/fakeGarmin.ts";
import { PASSWORD, USERNAME } from "../../../src/garmin/auth/__fixtures__/pages.ts";
import type { FetchFn } from "../../../src/garmin/auth/index.ts";
import { localDateOf } from "../../../src/garmin/data/dates.ts";
import { fakeClock, fakeGarmin as fakeData } from "../../../src/garmin/data/__fixtures__/fakeGarmin.ts";
import { FileCache } from "../src/fileCache.ts";
import { openRuntime, type Runtime } from "../src/runtime.ts";

export { PASSWORD, USERNAME };
export const MFA_CODE = "123456";
export const NOW = Date.parse("2026-12-27T09:00:00+08:00");
export const TODAY = localDateOf(NOW);

export async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "getido-test-"));
  after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

// A cache file as a finished first sync leaves it: 90 demo days, ending on TODAY, on the chosen demo day.
// `today` is TODAY unless a test that runs on the real clock (the stdio smoke test) passes its own.
export async function writeDemoCache(path: string, day = "Mostly steady", today = TODAY, syncedAt = new Date(NOW).toISOString()): Promise<void> {
  const cache = await FileCache.open(path, 0);
  await loadDemoCache(today, syncedAt, cache as never);
  await applyDemoDay(day, cache, today);
  await cache.flush();
}

export async function runtimeIn(dir: string, extra: Parameters<typeof openRuntime>[0] = {}): Promise<Runtime> {
  return openRuntime({ dir, now: () => NOW, cacheDelayMs: 0, sleep: async () => undefined, ...extra });
}

// Garmin at the HTTP level. Sign-in goes to the sign-in fixture; connectapi reads go to the data fixture with a
// bearer check, on a fake clock so pacing does not wait.
export function garminFetch(o: { mfa?: "totp" } = {}) {
  const signIn = fakeSignIn({ cookies: "manual", ...(o.mfa ? { mfa: o.mfa } : {}) });
  const clock = fakeClock(NOW);
  const data = fakeData(clock);
  const hosts = new Set<string>();
  const fetch: FetchFn = async (url, init) => {
    const u = new URL(url);
    hosts.add(u.host);
    const isRead = u.host === "connectapi.garmin.com" && !u.pathname.startsWith("/userprofile-service/socialProfile");
    if (isRead) {
      const bearer = new Headers(init?.headers).get("authorization") ?? "";
      if (!/^Bearer AT-\d+$/.test(bearer)) return new Response("no", { status: 401 });
      const res = await data.authedFetch(`${u.pathname}${u.search}`);
      Object.defineProperty(res, "url", { value: url });
      return res;
    }
    return signIn.fetch(url, init);
  };
  return { fetch, signIn, data, clock, hosts };
}
