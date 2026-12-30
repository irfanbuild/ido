import { HostNotAllowed, Network } from "./errors.ts";

export const ALLOWED_HOSTS = ["sso.garmin.com", "connectapi.garmin.com", "diauth.garmin.com"];
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

// URL parsing is by hand: React Native's URL class does not implement every getter.
const HTTPS_URL = /^https:\/\/([^/:?#@\\]+)([/?#].*)?$/i;
export function parseUrl(url: string): { host: string; path: string; query: [string, string][] } {
  const m = HTTPS_URL.exec(url);
  if (!m || !ALLOWED_HOSTS.includes((m[1] ?? "").toLowerCase())) throw new HostNotAllowed();
  const rest = m[2] ?? "";
  const [path = "", q = ""] = rest.split("#")[0]!.split(/\?(.*)/s);
  const query = q === "" ? [] : q.split("&").map((p): [string, string] => {
    const [k = "", v = ""] = p.split("=");
    return [decodeURIComponent(k), decodeURIComponent(v)];
  });
  return { host: (m[1] ?? "").toLowerCase(), path, query };
}

// Checks the URL before the call and response.url (after redirects) after it. A failure of the
// underlying fetch becomes Network, so no URL or request detail leaks into an error.
export function guardedFetch(inner: FetchFn): FetchFn {
  return async (url, init) => {
    parseUrl(url);
    let res: Response;
    try {
      res = await inner(url, init);
    } catch {
      throw new Network();
    }
    if (res.url) parseUrl(res.url);
    return res;
  };
}
