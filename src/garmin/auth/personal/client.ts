// Garmin's official Personal API: a key made in Garmin Connect is exchanged for a bearer token, and
// data is read with that token. No password, no SSO, no refresh token. The key is a secret: it is
// sent only to PERSONAL_HOST, kept only in the store, and never put in an error or a log.
import { base64urlnopad } from "@scure/base";
import { diagnose, kindOf } from "../diagnostics.ts";
import { Blocked, HostNotAllowed, InvalidCredentials, KeyRefusedForNow, MalformedKey, Network, NotSignedIn, RateLimited, type BlockedStep } from "../errors.ts";
import type { FetchFn } from "../hosts.ts";
import type { PersonalStore, PersonalTokens } from "./store.ts";

export const PERSONAL_HOST = "personal.connectapi.garmin.com";
const API = `https://${PERSONAL_HOST}`;
export const PERSONAL_TOKEN_URL = `${API}/personalapitoken-service/personal-api/personal-api-key/token`;
export const PERSONAL_SETTINGS_PATH = "/userprofile-service/userprofile/settings";
const EXPIRY_MARGIN_MS = 60_000;
const DEFAULT_LIFETIME_MS = 3_600_000; // for a token whose expiry cannot be read
const MAX_LIFETIME_MS = 24 * 3_600_000;
const SHORT_LIFETIME_MS = 5 * 60_000; // the token already looks expired: the phone's clock is likely off
// Printable ASCII with no spaces: anything else cannot be a header value, and a fetch that refuses
// a header can quote it in its error.
const KEY = /^[\x21-\x7e]{8,4096}$/;
const BEARER = /^[A-Za-z0-9._~+/=-]{16,8192}$/;

export interface PersonalAuthDeps {
  fetch: FetchFn;
  store: PersonalStore;
  now: () => number;
}

const onHost = (url: string): boolean => url.toLowerCase().startsWith(`${API}/`);

// The expiry in a JWT's payload, in ms, or null when the token is not one or has none.
export function jwtExpiry(token: string): number | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const text = String.fromCharCode(...base64urlnopad.decode(part.replace(/=+$/, "")));
    const exp = (JSON.parse(text) as { exp?: unknown }).exp;
    return typeof exp === "number" && Number.isFinite(exp) && exp > 0 ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function createPersonalAuth(deps: PersonalAuthDeps) {
  // Moves on at logout and at each connect, so an exchange still in flight stores nothing afterwards.
  let generation = 0;
  let renewing: { generation: number; tokens: Promise<PersonalTokens> } | undefined;

  // Only this host, checked before the call and after any redirect. A failure of fetch itself becomes
  // Network with nothing of the request in it.
  async function call(url: string, init: RequestInit): Promise<Response> {
    if (!onHost(url)) throw new HostNotAllowed();
    let res: Response;
    try {
      res = await deps.fetch(url, { ...init, credentials: "omit" });
    } catch {
      throw new Network();
    }
    if (res.url && !onHost(res.url)) throw new HostNotAllowed();
    return res;
  }

  // Throws what a refusal of the exchange or of the first read means.
  async function refuse(step: BlockedStep, url: string, res: Response, secrets: readonly string[]): Promise<never> {
    if (res.status === 429 || res.status === 427) {
      const after = Number(res.headers.get("retry-after"));
      throw new RateLimited(Number.isFinite(after) && after > 0 ? after : undefined);
    }
    if (res.status >= 500) throw new Network();
    const body = await res.text().catch(() => "");
    const kind = kindOf(res.status, res.headers, body);
    const challenged = kind === "cloudflare" || kind === "challenge-page";
    if ((res.status === 401 || res.status === 403) && !challenged) {
      throw new InvalidCredentials("key", res.status);
    }
    throw new Blocked(diagnose(step, url, res, body, secrets));
  }

  const secretsOf = (...values: string[]): string[] => values.flatMap((v) => [v, encodeURIComponent(v)]);

  async function exchange(key: string): Promise<{ accessToken: string; expiresAt: number }> {
    const res = await call(PERSONAL_TOKEN_URL, { method: "POST", headers: { Authorization: `ApiKey ${key}`, Accept: "*/*" } });
    if (!res.ok) await refuse("key-exchange", PERSONAL_TOKEN_URL, res, secretsOf(key));
    let accessToken: string;
    try { accessToken = (await res.text()).trim(); } catch { throw new Network(); }
    // A challenge page or anything else that is not a token. Its text is not kept: it may hold one.
    if (!BEARER.test(accessToken) || accessToken === key) throw new Blocked();
    const now = deps.now();
    const exp = jwtExpiry(accessToken) ?? now + DEFAULT_LIFETIME_MS;
    const expiresAt = exp - EXPIRY_MARGIN_MS <= now ? now + SHORT_LIFETIME_MS : Math.min(exp, now + MAX_LIFETIME_MS);
    return { accessToken, expiresAt };
  }

  const get = (path: string, token: string): Promise<Response> =>
    call(API + path, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });

  // A new bearer for the stored key. One at a time for each generation (a renewal begun before a
  // logout or connect is never shared after it); `stale` is the token that stopped working, so a
  // caller that arrives late uses the one already fetched.
  function renew(stale: string): Promise<PersonalTokens> {
    if (renewing?.generation === generation) return renewing.tokens;
    const started = generation;
    const tokens = (async () => {
      const t = await deps.store.get();
      if (!t) throw new NotSignedIn("key");
      if (t.accessToken !== stale) return t;
      let fresh: { accessToken: string; expiresAt: number };
      try {
        fresh = await exchange(t.apiKey);
      } catch (error) {
        if (!(error instanceof InvalidCredentials)) throw error;
        // 401: the key was deleted in Garmin Connect or has expired, so it is dropped from the device.
        // A 403 is kept, in case it passes.
        if (error.status !== 401) throw new KeyRefusedForNow();
        if (started === generation) await deps.store.clear();
        throw new NotSignedIn("key");
      }
      if (started !== generation) throw new NotSignedIn("key");
      const next = { ...t, ...fresh };
      await deps.store.set(next);
      return next;
    })();
    const run = { generation: started, tokens };
    renewing = run;
    const done = (): void => { if (renewing === run) renewing = undefined; };
    tokens.then(done, done);
    return tokens;
  }

  async function current(): Promise<PersonalTokens> {
    const t = await deps.store.get();
    if (!t) throw new NotSignedIn("key");
    return t.expiresAt - EXPIRY_MARGIN_MS <= deps.now() ? renew(t.accessToken) : t;
  }

  return {
    // Exchanges the key and reads the profile with the new token; only then is anything stored.
    async connect(key: string): Promise<{ displayName: string }> {
      const apiKey = key.trim(); // a paste can bring spaces and line breaks with it
      if (!KEY.test(apiKey)) throw new MalformedKey();
      const started = ++generation;
      const fresh = await exchange(apiKey);
      const url = API + PERSONAL_SETTINGS_PATH;
      const secrets = secretsOf(apiKey, fresh.accessToken);
      const res = await get(PERSONAL_SETTINGS_PATH, fresh.accessToken);
      if (!res.ok) await refuse("key-profile", url, res, secrets);
      let body: string;
      try { body = await res.text(); } catch { throw new Network(); }
      let displayName: unknown;
      try { displayName = (JSON.parse(body) as { displayName?: unknown }).displayName; } catch { throw new Network(); }
      if (typeof displayName !== "string" || displayName === "") throw new Blocked(diagnose("key-profile", url, res, body, secrets));
      if (started !== generation) throw new NotSignedIn("key");
      try {
        await deps.store.set({ apiKey, ...fresh, displayName });
      } catch (error) {
        await deps.store.clear().catch(() => undefined); // no half-written key
        throw error;
      }
      return { displayName };
    },
    async restore(): Promise<{ displayName: string }> {
      return { displayName: (await current()).displayName };
    },
    // `path` is a path on PERSONAL_HOST, never a full URL.
    async authedFetch(path: string): Promise<Response> {
      if (!/^\/(?!\/)/.test(path) || path.includes("\\")) throw new HostNotAllowed();
      const t = await current();
      const res = await get(path, t.accessToken);
      return res.status === 401 ? get(path, (await renew(t.accessToken)).accessToken) : res;
    },
    // Removes the key and the bearer from the device. The key itself lives on until it is deleted in Garmin Connect.
    async logout(): Promise<void> {
      generation++;
      await deps.store.clear();
    },
  };
}
export type PersonalAuth = ReturnType<typeof createPersonalAuth>;
