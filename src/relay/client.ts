// Browser side of the relay (handler.ts): a FetchFn and a CookieJar for createGarminAuth.
// The page cannot hold Garmin's cookies, so this keeps them in memory per Garmin host for the
// length of one sign-in, and follows redirects itself so the cookies of every hop are kept.
import type { CookieJar } from "../garmin/auth/cookies.ts";
import type { FetchFn } from "../garmin/auth/hosts.ts";
import { RELAY_HOSTS } from "./handler.ts";

const FORBIDDEN = ["cookie", "user-agent", "referer", "origin"];
const MAX_REDIRECTS = 10;
const NULL_BODY = [101, 204, 205, 304];

export interface RelayClient {
  fetch: FetchFn;
  jar: CookieJar; // pass to createGarminAuth: cookies live here, not in the browser
  clear(): void;
}

export function createRelayClient(relayBase: string, inner: typeof fetch = (u, i) => fetch(u, i)): RelayClient {
  const base = relayBase.replace(/\/+$/, "");
  const cookies = new Map<string, Map<string, string>>(); // host -> name -> value

  const toRelay = (url: string): { host: string; relayUrl: string } => {
    const m = /^https:\/\/([^/?#]+)(.*)$/i.exec(url);
    if (!m) throw new TypeError("relay: https URL expected");
    const host = (m[1] ?? "").toLowerCase();
    // The same check the native path makes on every hop (guardedFetch cannot: the rebuilt Response has no url).
    if (!RELAY_HOSTS.includes(host)) throw new TypeError("relay: host not allowed");
    return { host, relayUrl: `${base}/${host}${m[2] || "/"}` };
  };

  const absorb = (host: string, res: Response): void => {
    const raw = res.headers.get("x-ido-set-cookie");
    if (!raw) return;
    const jar = cookies.get(host) ?? new Map<string, string>();
    for (const line of JSON.parse(raw) as string[]) {
      const [pair = ""] = line.split(";");
      const i = pair.indexOf("=");
      if (i <= 0) continue;
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      if (value === "" || /;\s*max-age=0\b/i.test(line)) jar.delete(name);
      else jar.set(name, value);
    }
    cookies.set(host, jar);
  };

  const once = async (url: string, init: RequestInit): Promise<{ res: Response; host: string }> => {
    const { host, relayUrl } = toRelay(url);
    const headers = new Headers(init.headers);
    for (const name of FORBIDDEN) {
      const v = headers.get(name);
      if (v !== null) { headers.delete(name); headers.set(`x-ido-h-${name}`, v); }
    }
    const jar = cookies.get(host);
    if (jar && jar.size > 0) headers.set("x-ido-h-cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await inner(relayUrl, { ...init, headers, credentials: "omit", redirect: "manual" });
    absorb(host, res);
    return { res, host };
  };

  const relayFetch: FetchFn = async (url, init = {}) => {
    let current = url;
    let req: RequestInit = init;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const { res } = await once(current, req);
      const location = res.headers.get("x-ido-location");
      const status = Number(res.headers.get("x-ido-status") ?? res.status);
      if (location === null || status < 300 || status >= 400) {
        // Hand back a plain Response: its url is empty, so the auth module's host check runs on
        // each hop's URL through toRelay and the relay's own allowlist instead.
        // 204, 205 and 304 must not carry a body: new Response() throws if given one.
        const body = NULL_BODY.includes(res.status) ? null : res.body;
        return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
      }
      void res.body?.cancel();
      const fromHost = toRelay(current).host;
      current = location;
      // 307 and 308 keep the method and body; the rest become a GET, as browsers do.
      req = status === 307 || status === 308 ? req : { method: "GET", headers: withoutBody(req.headers) };
      // As browsers do: credentials do not follow a redirect to another host.
      if (toRelay(current).host !== fromHost) { const h = new Headers(req.headers); h.delete("authorization"); req = { ...req, headers: h }; }
    }
    throw new TypeError("relay: too many redirects");
  };

  return {
    fetch: relayFetch,
    jar: { prepare: (_u, init) => init, absorb: () => {}, clear: () => cookies.clear() },
    clear: () => cookies.clear(),
  };
}

function withoutBody(h: HeadersInit | undefined): Headers {
  const headers = new Headers(h);
  headers.delete("content-type");
  headers.delete("content-length");
  return headers;
}
