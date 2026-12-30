// Port of the python-garminconnect sign-in (MIT, https://github.com/cyberjunky/python-garminconnect),
// version 0.3.21: its SSO embed widget strategy and its DI OAuth2 token exchange, rewritten for
// TypeScript. No existing TypeScript port was reused (see README.md).
// Unofficial route: Garmin has not sanctioned it. See README.md in this folder.
import type { CookieJar } from "./cookies.ts";
import { diagnose, isLoginForm, pageTitle } from "./diagnostics.ts";
import { Blocked, HostNotAllowed, InvalidCredentials, MfaInvalid, MfaRequired, Network, NotSignedIn, RateLimited, type BlockedStep } from "./errors.ts";
import { basicAuth, formEncode } from "./form.ts";
import { guardedFetch, parseUrl, type FetchFn } from "./hosts.ts";
import type { TokenStore, Tokens } from "./tokens.ts";

const SSO = "https://sso.garmin.com/sso";
const EMBED = `${SSO}/embed`;
const API = "https://connectapi.garmin.com";
const DI_TOKEN_URL = "https://diauth.garmin.com/di-oauth2-service/oauth/token";
const DI_GRANT = "https://connectapi.garmin.com/di-oauth2-service/oauth/grant/service_ticket";
// Tried in this order, as python-garminconnect does; refresh uses the one that issued the token.
export const DI_CLIENT_IDS = ["GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2", "GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4", "GARMIN_CONNECT_MOBILE_ANDROID_DI", "GARMIN_CONNECT_MOBILE_IOS_DI"];
// SSO pages: a desktop browser identity (python-garminconnect DESKTOP_USER_AGENT). The old
// "GCM-iOS-5.7.2.1" was garth's, and garth's mobile route stopped working in March 2026.
const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};
// connectapi and diauth: the Android app identity python-garminconnect sends.
const NATIVE_HEADERS: Record<string, string> = {
  "User-Agent": "GCM-Android-5.23",
  "X-Garmin-User-Agent": "com.garmin.android.apps.connectmobile/5.23; ; Google/sdk_gphone64_arm64/google; Android/33; Dalvik/2.1.0",
  "X-Garmin-Paired-App-Version": "10861",
  "X-Garmin-Client-Platform": "Android",
  "X-App-Ver": "10861",
  "X-Lang": "en",
  "X-GCExperience": "GC5",
  "Accept-Language": "en-US,en;q=0.9",
};
const EMBED_PARAMS: [string, string][] = [["id", "gauth-widget"], ["embedWidget", "true"], ["gauthHost", SSO]];
const SIGNIN_PARAMS: [string, string][] = [
  ["id", "gauth-widget"], ["embedWidget", "true"], ["gauthHost", EMBED], ["service", EMBED], ["source", EMBED],
  ["redirectAfterAccountLoginUrl", EMBED], ["redirectAfterAccountCreationUrl", EMBED],
];
// Pause between loading the sign-in page and posting it: Cloudflare flags a rapid GET then POST.
export const SIGNIN_DELAY_MS = { min: 3000, max: 8000 };
const EXPIRY_MARGIN_MS = 60_000;
const DEFAULT_LIFETIME_S = 3600;

export interface AuthDeps {
  fetch: FetchFn;
  store: TokenStore;
  cookies: CookieJar;
  randomBytes: (n: number) => Uint8Array;
  now: () => number;
  sleep?: (ms: number) => Promise<void>; // defaults to a timer; tests pass a no-op
}
export interface Session { displayName: string }

function retryAfter(res: Response): number | undefined {
  const n = Number(res.headers.get("retry-after"));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}
async function text(res: Response): Promise<string> {
  try { return await res.text(); } catch { throw new Network(); }
}
// A refusal with a safe diagnostic. `secrets` are values to remove from it (see diagnostics.ts).
function refuse(step: BlockedStep, url: string, res: Response, body: string, secrets: readonly string[]): Blocked {
  return new Blocked(diagnose(step, url, res, body, secrets));
}
// Shared status handling: 429 (and Garmin's 427) and server errors are named, anything else not ok
// is a diagnosed refusal.
async function failIfNotOk(step: BlockedStep, url: string, res: Response, secrets: readonly string[]): Promise<void> {
  if (res.ok) return;
  if (res.status === 429 || res.status === 427) throw new RateLimited(retryAfter(res));
  if (res.status >= 500) throw new Network();
  throw refuse(step, url, res, await res.text().catch(() => ""), secrets);
}

const CSRF = /name="_csrf"\s+value="([^"]+)"/;
const TICKET = /\?ticket=(ST-[^"&\s]+)/;
const MFA_VARS = /var\s+(customerGuid|mfaMethod|locale|clientId|codeSentTo)\s*=\s*"([^"]*)"\s*;/g;
type Page =
  | { kind: "success"; ticket: string }
  | { kind: "mfa"; csrf: string; vars: Map<string, string> }
  | { kind: "rejected" } // the form again, or a title that says the credentials were wrong
  | { kind: "other" }; // a challenge page, a locked account or anything we do not recognise
export function readPage(body: string): Page {
  const title = pageTitle(body).toLowerCase();
  const csrf = CSRF.exec(body)?.[1];
  if (/bad gateway|service unavailable|cloudflare|just a moment|locked|unable to (sign in|login)/.test(title)) return { kind: "other" };
  if (title === "success") {
    const ticket = TICKET.exec(body)?.[1];
    return ticket ? { kind: "success", ticket } : { kind: "other" };
  }
  if (/invalid|incorrect|account error/.test(title)) return { kind: "rejected" };
  // The MFA page can carry the same title as the sign-in form; its inline variables tell them apart.
  const vars = new Map([...body.matchAll(MFA_VARS)].map((m): [string, string] => [m[1] ?? "", m[2] ?? ""]));
  if (csrf && (title.includes("mfa") || (title.includes("authentication application") && vars.get("mfaMethod")))) return { kind: "mfa", csrf, vars };
  if (csrf && (title.includes("authentication application") || isLoginForm(body))) return { kind: "rejected" };
  return { kind: "other" };
}

export function createGarminAuth(deps: AuthDeps) {
  const guarded = guardedFetch(deps.fetch);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let refreshing: Promise<Tokens> | undefined;

  // One SSO request with browser headers and the session cookies. Returns the page; a non-2xx
  // becomes InvalidCredentials (401 on the credential POST), RateLimited, Network or Blocked.
  async function sso(step: BlockedStep, url: string, secrets: readonly string[], o: { referer?: string; form?: [string, string][]; json?: Record<string, string> } = {}): Promise<{ res: Response; body: string }> {
    const headers: Record<string, string> = { ...BROWSER_HEADERS };
    if (o.referer) headers.Referer = o.referer;
    let body: string | undefined;
    if (o.form) { headers["Content-Type"] = "application/x-www-form-urlencoded"; body = formEncode(o.form); }
    if (o.json) { headers["Content-Type"] = "application/json"; headers.Accept = "application/json, text/plain, */*"; body = JSON.stringify(o.json); }
    const init = deps.cookies.prepare(url, { method: body === undefined ? "GET" : "POST", headers, ...(body === undefined ? {} : { body }) });
    const res = await guarded(url, init);
    deps.cookies.absorb(url, res);
    if (step === "sso-signin-submit" && res.status === 401) throw new InvalidCredentials();
    await failIfNotOk(step, url, res, secrets);
    return { res, body: await text(res) };
  }

  function diPost(clientId: string, accept: string, form: [string, string][]): Promise<Response> {
    return guarded(DI_TOKEN_URL, {
      method: "POST",
      headers: { ...NATIVE_HEADERS, Authorization: basicAuth(clientId), Accept: accept, "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
      body: formEncode(form),
    });
  }
  async function readTokens(res: Response, clientId: string, previous?: Tokens): Promise<Omit<Tokens, "displayName"> | null> {
    let j: Record<string, unknown>;
    try { j = JSON.parse(await text(res)) as Record<string, unknown>; } catch { return null; }
    const refreshToken = typeof j.refresh_token === "string" ? j.refresh_token : previous?.refreshToken;
    if (typeof j.access_token !== "string" || !refreshToken) return null;
    const life = Number(j.expires_in);
    return { accessToken: j.access_token, refreshToken, clientId, expiresAt: deps.now() + (Number.isFinite(life) && life > 0 ? life : DEFAULT_LIFETIME_S) * 1000 };
  }

  // The service ticket becomes DI OAuth2 tokens. Each client id is tried in turn; when none
  // works the last refusal is reported.
  async function exchangeTicket(ticket: string, secrets: readonly string[]): Promise<Omit<Tokens, "displayName">> {
    let last: { res: Response; body: string } | undefined;
    for (const clientId of DI_CLIENT_IDS) {
      const res = await diPost(clientId, "application/json,text/html;q=0.9,*/*;q=0.8", [["client_id", clientId], ["service_ticket", ticket], ["grant_type", DI_GRANT], ["service_url", EMBED]]);
      if (res.status === 429) throw new RateLimited(retryAfter(res));
      if (res.ok) {
        const t = await readTokens(res.clone(), clientId);
        if (t) return t;
      }
      last = { res, body: await res.text().catch(() => "") };
    }
    if (last && last.res.status >= 500) throw new Network();
    throw last ? refuse("di-exchange", DI_TOKEN_URL, last.res, last.body, secrets) : new Network();
  }

  async function login(credentials: { username: string; password: string }, askMfaCode?: () => Promise<string>): Promise<Session> {
    const username = credentials.username.trim();
    // An empty field never reaches Garmin: it would only earn an unclear refusal.
    if (!username || !credentials.password) throw new InvalidCredentials();
    const secrets: string[] = [credentials.username, username, encodeURIComponent(username), credentials.password];
    deps.cookies.clear();
    await sso("sso-embed", `${EMBED}?${formEncode(EMBED_PARAMS)}`, secrets);
    const signinUrl = `${SSO}/signin?${formEncode(SIGNIN_PARAMS)}`;
    const form = await sso("sso-signin-page", signinUrl, secrets, { referer: EMBED });
    const csrf = CSRF.exec(form.body)?.[1];
    if (!csrf) throw refuse("sso-signin-page", signinUrl, form.res, form.body, secrets);
    const { min, max } = SIGNIN_DELAY_MS;
    await sleep(min + Math.floor(((deps.randomBytes(1)[0] ?? 0) / 255) * (max - min)));
    const submitted = await sso("sso-signin-submit", signinUrl, secrets, { referer: signinUrl, form: [["username", username], ["password", credentials.password], ["embed", "true"], ["_csrf", csrf]] });
    let page = readPage(submitted.body);
    if (page.kind === "rejected") throw new InvalidCredentials();
    if (page.kind === "mfa") {
      if (!askMfaCode) throw new MfaRequired();
      for (const v of page.vars.values()) if (v.length > 3) secrets.push(v);
      await requestMfaCode(page.vars, signinUrl, secrets);
      const code = (await askMfaCode()).trim();
      secrets.push(code);
      const mfaUrl = `${SSO}/verifyMFA/loginEnterMfaCode?${formEncode(SIGNIN_PARAMS)}`;
      const answered = await sso("sso-mfa-submit", mfaUrl, secrets, { referer: signinUrl, form: [["mfa-code", code], ["embed", "true"], ["_csrf", page.csrf], ["fromPage", "setupEnterMfaCode"]] });
      page = readPage(answered.body);
      if (page.kind === "mfa" || page.kind === "rejected") throw new MfaInvalid();
      if (page.kind !== "success") throw refuse("sso-mfa-submit", mfaUrl, answered.res, answered.body, secrets);
    } else if (page.kind !== "success") {
      throw refuse("sso-signin-submit", signinUrl, submitted.res, submitted.body, secrets);
    }
    secrets.push(page.ticket);
    const tokens = await exchangeTicket(page.ticket, secrets);
    secrets.push(tokens.accessToken, tokens.refreshToken);
    const displayName = await profileName(tokens.accessToken, secrets);
    await deps.store.set({ ...tokens, displayName });
    return { displayName };
  }

  // Email and SMS codes are only sent when asked for, as the page's "Request a new code" link does.
  async function requestMfaCode(vars: Map<string, string>, referer: string, secrets: readonly string[]): Promise<void> {
    const method = (vars.get("mfaMethod") ?? "").toLowerCase();
    if ((method !== "email" && method !== "sms") || vars.get("codeSentTo")) return;
    await sso("sso-mfa-request", `${SSO}/verifyMFA/mfaCode?${formEncode([["clientId", vars.get("clientId") ?? ""]])}`, secrets, {
      referer, json: { customerGuid: vars.get("customerGuid") ?? "", mfaMethod: vars.get("mfaMethod") ?? "", locale: vars.get("locale") ?? "" },
    });
  }

  async function profileName(accessToken: string, secrets: readonly string[]): Promise<string> {
    const url = `${API}/userprofile-service/socialProfile`;
    const res = await guarded(url, { headers: { ...NATIVE_HEADERS, Authorization: `Bearer ${accessToken}`, Accept: "*/*" } });
    await failIfNotOk("profile", url, res, secrets);
    const body = await text(res);
    let name: unknown;
    try { name = (JSON.parse(body) as Record<string, unknown>).displayName; } catch { throw new Network(); }
    if (typeof name !== "string") throw refuse("profile", url, res, body, secrets);
    return name;
  }

  async function refresh(): Promise<Tokens> {
    refreshing ??= (async () => {
      const t = await deps.store.get();
      if (!t) throw new NotSignedIn();
      const res = await diPost(t.clientId, "application/json", [["grant_type", "refresh_token"], ["client_id", t.clientId], ["refresh_token", t.refreshToken]]);
      if (res.status === 400 || res.status === 401) {
        await deps.store.clear();
        throw new NotSignedIn();
      }
      await failIfNotOk("di-refresh", DI_TOKEN_URL, res, [t.accessToken, t.refreshToken]);
      const fresh = await readTokens(res, t.clientId, t);
      if (!fresh) throw new Network();
      const next = { ...fresh, displayName: t.displayName };
      await deps.store.set(next);
      return next;
    })().finally(() => { refreshing = undefined; });
    return refreshing;
  }

  async function fresh(): Promise<Tokens> {
    const t = await deps.store.get();
    if (!t) throw new NotSignedIn();
    return t.expiresAt - EXPIRY_MARGIN_MS <= deps.now() ? refresh() : t;
  }

  return {
    login,
    refresh: async (): Promise<Session> => ({ displayName: (await refresh()).displayName }),
    restore: async (): Promise<Session> => ({ displayName: (await fresh()).displayName }),
    async logout(): Promise<void> {
      await deps.store.clear();
      deps.cookies.clear(); // a no-op for the platform jar: the native SSO cookie stays (see README)
    },
    // `path` is a path on connectapi.garmin.com ("/usersummary-service/..."), never a full URL.
    async authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
      if (!/^\/(?!\/)/.test(path) || path.includes("\\")) throw new HostNotAllowed();
      const url = API + path;
      parseUrl(url);
      const call = (t: Tokens) => {
        const headers = new Headers(init.headers);
        for (const [k, v] of Object.entries(NATIVE_HEADERS)) if (!headers.has(k)) headers.set(k, v);
        headers.set("Authorization", `Bearer ${t.accessToken}`);
        return guarded(url, { ...init, headers });
      };
      const res = await call(await fresh());
      return res.status === 401 ? call(await refresh()) : res;
    },
  };
}
export type GarminAuth = ReturnType<typeof createGarminAuth>;
