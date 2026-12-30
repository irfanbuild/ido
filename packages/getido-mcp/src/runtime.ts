// What every command shares: the config folder, the sign-in on disk (over the app's own connection module,
// the Garmin sign-in or a Personal API key) and the data cache on disk. `fetch` and the clock are injected
// so tests run the real code against a fake Garmin.
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { createGarminAuth, ManualCookieJar, type FetchFn } from "../../../src/garmin/auth/index.ts";
import { createPersonalAuth } from "../../../src/garmin/auth/personal/index.ts";
import { createConnection, type Connection } from "../../../src/session/connection.ts";
import { access } from "node:fs/promises";
import { FileCache } from "./fileCache.ts";
import { cachePath, configDir, REFRESH_LOCK_FILE, SYNC_LOCK_FILE, tokensPath } from "./paths.ts";
import { lockWithWait } from "./lock.ts";
import { REFRESH_LOCK_STALE_MS, sharedRefresh } from "./sharedRefresh.ts";
import { createFileState, type FileState } from "./state.ts";

export interface RuntimeDeps {
  dir?: string;
  fetch?: FetchFn;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>; // paces the sign-in's own pause; tests pass a no-op
  cacheDelayMs?: number;
}
export interface Runtime {
  dir: string;
  state: FileState;
  auth: Connection;
  cache: FileCache;
  now: () => number;
  syncLockPath: string;
  // Deletes the tokens and the cache file. It first waits for a token refresh in another process to finish (so the
  // refresh cannot save tokens after the wipe); `lockBusy` says it could not and wiped anyway.
  logout(o?: { lockWaitMs?: number }): Promise<{ lockBusy: boolean }>;
}

export async function openRuntime(deps: RuntimeDeps = {}): Promise<Runtime> {
  const dir = deps.dir ?? configDir();
  const now = deps.now ?? (() => Date.now());
  const state = createFileState(tokensPath(dir));
  const fetchFn: FetchFn = sharedRefresh(deps.fetch ?? ((url, init) => fetch(url, init)), { lockPath: join(dir, REFRESH_LOCK_FILE), tokens: state.garminTokens, replace: state.replaceGarmin, now });
  const garmin = createGarminAuth({
    fetch: fetchFn, store: state.garminTokens, cookies: new ManualCookieJar(),
    randomBytes: (n) => new Uint8Array(randomBytes(n)), now, ...(deps.sleep ? { sleep: deps.sleep } : {}),
  });
  const personal = createPersonalAuth({ fetch: fetchFn, store: state.personalTokens, now });
  const connection = createConnection({ garmin, personal, methods: state.methods, garminTokens: state.garminTokens, personalTokens: state.personalTokens });
  // A cache that has been written for a sign-in is never written once that sign-in is gone (logout in another
  // terminal). "Has been written for a sign-in" starts when this process signs in or restores one.
  let tokensSeen = false;
  const seen = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => { const r = await fn(...a); tokensSeen = true; return r; };
  const auth: Connection = { ...connection, login: seen(connection.login), connectKey: seen(connection.connectKey), restore: seen(connection.restore) };
  // A cache whose sign-in has been removed (logout in another terminal) is never written again.
  const exists = (p: string): Promise<boolean> => access(p).then(() => true, () => false);
  tokensSeen = await exists(state.path);
  const signedOut = async (): Promise<boolean> => { if (await exists(state.path)) { tokensSeen = true; return false; } return tokensSeen; };
  const cache = await FileCache.open(cachePath(dir), { ...(deps.cacheDelayMs !== undefined ? { delayMs: deps.cacheDelayMs } : {}), signedOut });
  return {
    dir, state, auth, cache, now, syncLockPath: join(dir, SYNC_LOCK_FILE),
    async logout(o = {}) {
      let lock: Awaited<ReturnType<typeof lockWithWait>> | undefined;
      let lockBusy = false;
      try { lock = await lockWithWait(join(dir, REFRESH_LOCK_FILE), { staleMs: REFRESH_LOCK_STALE_MS, waitMs: o.lockWaitMs ?? 5_000 }); } catch { lockBusy = true; }
      try {
        let failure: unknown;
        await auth.logout().catch((e: unknown) => { failure = e; });
        await state.wipe();
        await cache.clear();
        if (failure) throw failure;
        return { lockBusy };
      } finally {
        await lock?.release();
      }
    },
  };
}
