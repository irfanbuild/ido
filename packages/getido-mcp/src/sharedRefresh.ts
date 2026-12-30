// Token refresh across processes. Garmin may rotate the refresh token on every refresh, so two processes
// (two assistants, a server and a terminal sync) refreshing with the same one would make the loser's request fail,
// and a failed refresh clears the sign-in. This wraps the fetch the sign-in uses: a refresh takes a lock file,
// looks at tokens.json first (if another process already refreshed, that answer is used and nothing is sent),
// saves the new tokens before it lets go of the lock, and, if Garmin still refuses, looks once more at
// tokens.json before the refusal is believed. The sign-in code itself (src/garmin/auth) is untouched.
import type { FetchFn, TokenStore, Tokens } from "../../../src/garmin/auth/index.ts";
import { lockWithWait } from "./lock.ts";

const DI_TOKEN_URL = "https://diauth.garmin.com/di-oauth2-service/oauth/token";
// The refresh lock is stale if its owner is dead; this is only the backstop for a reused pid (see lock.ts). A live owner
// heartbeats and its request is aborted at REFRESH_FETCH_TIMEOUT_MS, so it holds the lock for seconds.
export const REFRESH_LOCK_STALE_MS = 10 * 60_000;

// The refresh token a request would spend, or null when it is not a refresh.
export function refreshTokenOf(url: string, init?: RequestInit): string | null {
  if (url !== DI_TOKEN_URL || (init?.method ?? "GET") !== "POST" || typeof init?.body !== "string") return null;
  const form = new URLSearchParams(init.body);
  return form.get("grant_type") === "refresh_token" ? form.get("refresh_token") : null;
}

function answer(t: Tokens, url: string, now: number): Response {
  const res = new Response(JSON.stringify({ access_token: t.accessToken, refresh_token: t.refreshToken, expires_in: Math.max(1, Math.round((t.expiresAt - now) / 1000)) }), { status: 200, headers: { "content-type": "application/json" } });
  Object.defineProperty(res, "url", { value: url });
  return res;
}

export interface SharedRefreshDeps {
  lockPath: string;
  tokens: Pick<TokenStore, "get">;
  // Saves refreshed tokens only if a sign-in is still stored (false: it was removed meanwhile, by a logout).
  replace(tokens: Tokens): Promise<boolean>;
  now: () => number;
  waitMs?: number;
  fetchTimeoutMs?: number; // tests
}
export const REFRESH_FETCH_TIMEOUT_MS = 20_000; // a hung request is cut off, so the lock is held for seconds

// What the sign-in code sees when the sign-in was removed under it: a refusal, after which its own clear is a no-op.
const loggedOut = (url: string): Response => { const r = new Response("signed out", { status: 401 }); Object.defineProperty(r, "url", { value: url }); return r; };

const aborted = (): Error => new DOMException("The operation was aborted.", "AbortError");

export function sharedRefresh(inner: FetchFn, { lockPath, tokens, replace, now, waitMs = REFRESH_FETCH_TIMEOUT_MS + 20_000, fetchTimeoutMs = REFRESH_FETCH_TIMEOUT_MS }: SharedRefreshDeps): FetchFn {
  return async (url, init) => {
    const spent = refreshTokenOf(url, init);
    if (spent === null) return inner(url, init);
    if (init?.signal?.aborted) throw aborted(); // asked not to send: nothing is sent, no lock is taken
    const lock = await lockWithWait(lockPath, { staleMs: REFRESH_LOCK_STALE_MS, heartbeatMs: 5_000, waitMs });
    const abort = new AbortController();
    const forward = (): void => abort.abort();
    // The caller's abort and the timeout cut off the request until its answer starts; after that the body is read
    // to the end, because the rotated tokens in it must be saved.
    init?.signal?.addEventListener("abort", forward, { once: true });
    const timer = setTimeout(forward, fetchTimeoutMs);
    const headersIn = (): void => { clearTimeout(timer); init?.signal?.removeEventListener("abort", forward); };
    try {
      if (init?.signal?.aborted) throw aborted();
      const before = await tokens.get();
      if (!before) return loggedOut(url); // signed out while this waited: nothing to refresh, nothing to save
      if (before.refreshToken !== spent) return answer(before, url, now()); // another process refreshed while this one waited
      let res: Response;
      try { res = await inner(url, { ...init, signal: abort.signal }); } finally { headersIn(); }
      if (res.status === 200) {
        // Saved here, under the lock, so a process that takes the lock next sees the new refresh token.
        let fresh: Tokens | null = null;
        try {
          const j = (await res.clone().json()) as Record<string, unknown>;
          const life = Number(j.expires_in);
          if (typeof j.access_token === "string" && Number.isFinite(life) && life > 0) {
            fresh = { ...before, accessToken: j.access_token, refreshToken: typeof j.refresh_token === "string" ? j.refresh_token : before.refreshToken, expiresAt: now() + life * 1000 };
          }
        } catch { /* the sign-in code reads and saves the answer itself */ }
        // A logout while the request was in flight must stay done: no sign-in stored, nothing is put back.
        if (fresh && !(await replace(fresh))) return loggedOut(url);
        if (!fresh && !(await tokens.get())) return loggedOut(url);
      } else if (res.status === 400 || res.status === 401) {
        const after = await tokens.get();
        if (after && after.refreshToken !== spent) return answer(after, url, now()); // refused only because it was spent elsewhere
      }
      return res;
    } finally {
      headersIn();
      await lock.release();
    }
  };
}
