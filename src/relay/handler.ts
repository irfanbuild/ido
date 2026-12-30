// The Garmin relay: lets a browser page run iDo's Garmin sign-in and data calls.
// A browser cannot call Garmin directly: Garmin answers no Access-Control-Allow-Origin for other
// sites, and a page cannot send or read Cookie, Set-Cookie, User-Agent or Referer. The relay passes
// each request through and stores nothing: no logs, no KV, no cookies, no tokens.
//
// Request:  <relay>/<garmin host>/<path>?<query>: only the calls in ROUTES, https only, Origin required.
// Headers:  x-ido-h-<name> becomes <name> on the way out, for cookie, user-agent, referer and origin only.
//           Other request headers pass through except the browser's own (origin, referer, cookie, cf-*, sec-*).
// Response: status and body as Garmin sent them; redirects are not followed (x-ido-location carries
//           the Location); Set-Cookie lines come back as x-ido-set-cookie (JSON array).

export const RELAY_HOSTS = [
  "sso.garmin.com",
  "diauth.garmin.com",
  "connectapi.garmin.com",
  "personal.connectapi.garmin.com",
];

export interface RelayEnv {
  // Comma-separated origins allowed to call this relay, e.g. "https://ido.pages.dev,http://localhost:8081".
  // Empty or unset: every origin. A deployer who wants their relay for their own page only sets it.
  ALLOWED_ORIGINS?: string;
}

type Fetch = (input: Request) => Promise<Response>;

// Cloudflare Workers Rate Limiting binding (wrangler.toml [[ratelimits]]); absent in tests and in a
// deploy without it, then there is no limit.
interface RateLimit { limit(opts: { key: string }): Promise<{ success: boolean }> }
export interface RelayLimits { RATE_ALL?: RateLimit; RATE_SIGNIN?: RateLimit }

// The only calls iDo makes, per host. Anything else gets a 404 without a call to Garmin.
const ROUTES: Record<string, { method: string; path: RegExp }[]> = {
  "sso.garmin.com": [
    { method: "GET", path: /^\/sso\/(embed|signin)$/ },
    { method: "POST", path: /^\/sso\/signin$/ },
    { method: "POST", path: /^\/sso\/verifyMFA\/[A-Za-z]+$/ },
  ],
  "diauth.garmin.com": [{ method: "POST", path: /^\/di-oauth2-service\/oauth\/token$/ }],
  "connectapi.garmin.com": [{ method: "GET", path: /^\/[a-z0-9-]+-service\// }],
  "personal.connectapi.garmin.com": [
    { method: "POST", path: /^\/personalapitoken-service\/personal-api\/personal-api-key\/token$/ },
    // Only the five reads the key path makes (src/garmin/auth/personal, src/garmin/data/personal).
    { method: "GET", path: /^\/userprofile-service\/userprofile\/settings$/ },
    { method: "GET", path: /^\/activitylist-service\/activities\/search\/activities$/ },
    { method: "GET", path: /^\/usersummary-service\/v2\/dailysummaries$/ },
    { method: "GET", path: /^\/sleep-service\/sleep\/dailySleepSummariesByDate$/ },
    { method: "GET", path: /^\/hrv-service\/hrv\/daily\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}$/ },
  ],
};

// Request headers a page cannot set itself; sent as x-ido-h-<name>. No other x-ido-h-* is mapped.
const MAPPED = ["cookie", "user-agent", "referer", "origin"];
const PREFIX = "x-ido-h-";
const DROP = /^(origin|referer|cookie|host|cf-|sec-|x-forwarded-|x-real-ip|true-client-ip|content-length|connection|accept-encoding|x-ido-)/i;
// Every x-ido-* header the browser side reads must be listed here, or a cross-origin page reads null.
export const EXPOSED = ["x-ido-set-cookie", "x-ido-location", "x-ido-status", "x-ido-limit", "content-type", "retry-after", "server", "cf-ray"];

// An Origin header is required (every browser CORS call has one). With ALLOWED_ORIGINS set, it must be listed.
// An entry may hold one "*", which stands for letters, digits and hyphens inside a single host label, for
// preview hosts such as "https://*-getido.example.workers.dev" (Workers Builds names a preview
// "<version>-<worker>.<subdomain>.workers.dev").
export function originAllowed(origin: string, entry: string): boolean {
  if (!entry.includes("*")) return origin === entry;
  // One "*" only, inside a host that still has a fixed dotted part after it; anything else matches nothing.
  const parts = entry.split("*");
  if (parts.length !== 2) return false;
  const [head = "", tail = ""] = parts;
  if (!/^https?:\/\/([a-z0-9-]+\.)*[a-z0-9-]*$/.test(head) || !/^[a-z0-9-]*\.[a-z0-9.-]+$/.test(tail)) return false;
  if (!origin.startsWith(head) || !origin.endsWith(tail) || origin.length <= head.length + tail.length) return false;
  return /^[a-z0-9-]+$/.test(origin.slice(head.length, origin.length - tail.length));
}

function allowedOrigin(origin: string | null, env: RelayEnv): string | null {
  if (!origin) return null;
  const list = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (list.length === 0) return origin;
  return list.some((entry) => originAllowed(origin, entry)) ? origin : null;
}

function cors(origin: string, requested: string | null = null): Record<string, string> {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    // Echo the requested names: "*" never covers Authorization (Fetch spec; Safari and Firefox enforce it).
    "access-control-allow-headers": requested ?? "authorization, content-type",
    "access-control-expose-headers": EXPOSED.join(", "),
    "access-control-max-age": "600",
    vary: "Origin, Access-Control-Request-Headers",
  };
}

function plain(status: number, text: string, extra: Record<string, string> = {}): Response {
  return new Response(text, { status, headers: { "content-type": "text/plain", ...extra } });
}

// Splits "/sso.garmin.com/sso/embed?x=1" into the Garmin URL; null if the host or the call is not allowed.
export function targetUrl(relayUrl: string, method = "GET"): string | null {
  const u = new URL(relayUrl);
  const m = /^\/([^/]+)(\/.*)?$/.exec(u.pathname);
  if (!m) return null;
  const host = (m[1] ?? "").toLowerCase();
  const path = m[2] ?? "/";
  const routes = ROUTES[host];
  if (!routes || !routes.some((r) => r.method === method && r.path.test(path))) return null;
  return `https://${host}${path}${u.search}`;
}

export async function handle(req: Request, env: RelayEnv & RelayLimits, upstream: Fetch = (r) => fetch(r)): Promise<Response> {
  const origin = allowedOrigin(req.headers.get("origin"), env);
  if (origin === null) return plain(403, "origin not allowed");
  const corsHeaders = cors(origin);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin, req.headers.get("access-control-request-headers")) });

  const target = targetUrl(req.url, req.method);
  if (target === null) return plain(404, "not a call this relay makes", corsHeaders);

  // Per caller address: a cap on everything, and a tighter one on sign-in page posts (not the token exchange), so the relay
  // cannot be used to hammer Garmin's sign-in (which would get the relay's addresses blocked).
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
  const signin = req.method === "POST" && target.startsWith("https://sso.garmin.com/");
  if (env.RATE_ALL && !(await env.RATE_ALL.limit({ key: ip })).success) return plain(429, "relay rate limit", { ...corsHeaders, "retry-after": "60", "x-ido-limit": "relay" });
  if (signin && env.RATE_SIGNIN && !(await env.RATE_SIGNIN.limit({ key: ip })).success) return plain(429, "relay sign-in limit", { ...corsHeaders, "retry-after": "60", "x-ido-limit": "relay" });

  const headers = new Headers();
  req.headers.forEach((value, name) => {
    const n = name.toLowerCase();
    if (n.startsWith(PREFIX)) { const to = n.slice(PREFIX.length); if (MAPPED.includes(to)) headers.set(to, value); }
    else if (!DROP.test(n)) headers.set(n, value);
  });

  const hasBody = req.method !== "GET";
  let res: Response;
  try {
    res = await upstream(new Request(target, { method: req.method, headers, body: hasBody ? await req.arrayBuffer() : undefined, redirect: "manual" }));
  } catch {
    return plain(502, "Garmin did not answer", corsHeaders);
  }

  const out = new Headers(corsHeaders);
  for (const name of ["content-type", "retry-after", "server", "cf-ray"]) {
    const v = res.headers.get(name);
    if (v !== null) out.set(name, v);
  }
  const setCookies = res.headers.getSetCookie();
  if (setCookies.length > 0) out.set("x-ido-set-cookie", JSON.stringify(setCookies));
  const location = res.headers.get("location");
  if (location !== null) out.set("x-ido-location", new URL(location, target).toString());
  // A 3xx with a Location would make the browser follow it to Garmin itself; hand it back as 200 instead.
  const status = location !== null && res.status >= 300 && res.status < 400 ? 200 : res.status;
  if (status !== res.status) out.set("x-ido-status", String(res.status));
  // 204, 205 and 304 must not carry a body: new Response() throws if given one.
  return new Response([204, 205, 304].includes(status) ? null : res.body, { status, headers: out });
}

export default {
  fetch(req: Request, env: RelayEnv & RelayLimits): Promise<Response> {
    return handle(req, env);
  },
};
