import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXPOSED, handle, originAllowed, targetUrl } from "../handler.ts";
import { createRelayClient } from "../client.ts";

const RELAY = "https://relay.example.dev";

function upstreamRecorder(reply: (req: Request) => Response) {
  const seen: Request[] = [];
  return { seen, fetch: async (req: Request) => { seen.push(req); return reply(req); } };
}

describe("relay handler", () => {
  it("maps the path to an allowed Garmin host and refuses others", () => {
    expect(targetUrl(`${RELAY}/sso.garmin.com/sso/embed?a=1`)).toBe("https://sso.garmin.com/sso/embed?a=1");
    expect(targetUrl(`${RELAY}/diauth.garmin.com/di-oauth2-service/oauth/token`, "POST")).toBe("https://diauth.garmin.com/di-oauth2-service/oauth/token");
    expect(targetUrl(`${RELAY}/evil.example.com/x`)).toBeNull();
    expect(targetUrl(`${RELAY}/garmin.com.evil.com/x`)).toBeNull();
    // Only the calls iDo makes: other paths and methods on an allowed host are refused.
    expect(targetUrl(`${RELAY}/sso.garmin.com/`)).toBeNull();
    expect(targetUrl(`${RELAY}/sso.garmin.com/portal/api/login`, "POST")).toBeNull();
    expect(targetUrl(`${RELAY}/connectapi.garmin.com/hrv-service/hrv/1`, "DELETE")).toBeNull();
    expect(targetUrl(`${RELAY}/diauth.garmin.com/di-oauth2-service/oauth/token`, "GET")).toBeNull();
  });

  it("on the Personal API host passes the token post and the five reads iDo makes, nothing else", () => {
    const host = "personal.connectapi.garmin.com";
    const token = "/personalapitoken-service/personal-api/personal-api-key/token";
    const reads = [
      "/userprofile-service/userprofile/settings",
      "/activitylist-service/activities/search/activities?startDate=2026-12-01&limit=99",
      "/usersummary-service/v2/dailysummaries?startDate=2026-12-01&endDate=2026-12-02",
      "/sleep-service/sleep/dailySleepSummariesByDate?startDate=2026-12-01&endDate=2026-12-02",
      "/hrv-service/hrv/daily/2026-12-01/2026-12-02",
    ];
    expect(targetUrl(`${RELAY}/${host}${token}`, "POST")).toBe(`https://${host}${token}`);
    for (const path of reads) {
      expect(targetUrl(`${RELAY}/${host}${path}`)).toBe(`https://${host}${path}`);
      expect(targetUrl(`${RELAY}/${host}${path}`, "POST")).toBeNull();
    }
    for (const path of [
      token, "/hrv-service/hrv/2026-12-01", "/hrv-service/hrv/daily/2026-12-01/2026-12-02/x", "/userprofile-service/userprofile/settings/x",
      "/activity-service/activity/1", "/download-service/files/activity/1", "/weight-service/weight/range/2026-12-01/2026-12-02",
      "/usersummary-service/v2/dailysummaries/../../weight-service/x",
    ]) expect(targetUrl(`${RELAY}/${host}${path}`)).toBeNull();
  });

  it("answers the preflight and refuses unknown hosts without calling out", async () => {
    const up = upstreamRecorder(() => new Response("no"));
    const pre = await handle(new Request(`${RELAY}/sso.garmin.com/x`, { method: "OPTIONS", headers: { origin: "https://a.dev" } }), {}, up.fetch);
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-origin")).toBe("https://a.dev");
    const bad = await handle(new Request(`${RELAY}/example.com/x`, { headers: { origin: "https://a.dev" } }), {}, up.fetch);
    expect(bad.status).toBe(404);
    expect(up.seen).toHaveLength(0);
  });

  it("keeps to ALLOWED_ORIGINS when set", async () => {
    const up = upstreamRecorder(() => new Response("ok"));
    const env = { ALLOWED_ORIGINS: "https://mine.dev" };
    const no = await handle(new Request(`${RELAY}/sso.garmin.com/sso/embed`, { headers: { origin: "https://other.dev" } }), env, up.fetch);
    expect(no.status).toBe(403);
    const yes = await handle(new Request(`${RELAY}/sso.garmin.com/sso/embed`, { headers: { origin: "https://mine.dev" } }), env, up.fetch);
    expect(yes.status).toBe(200);
    const none = await handle(new Request(`${RELAY}/sso.garmin.com/sso/embed`), {}, up.fetch);
    expect(none.status).toBe(403);
    expect(up.seen).toHaveLength(1);
  });

  it("maps x-ido-h-* headers, drops the browser's own, and hands back cookies and redirects", async () => {
    const up = upstreamRecorder(() => {
      const h = new Headers({ location: "/sso/signin?x=1", "content-type": "text/html" });
      h.append("set-cookie", "A=1; Path=/; Secure");
      h.append("set-cookie", "B=2; Path=/");
      return new Response("", { status: 302, headers: h });
    });
    const res = await handle(new Request(`${RELAY}/sso.garmin.com/sso/embed`, {
      headers: { origin: "https://a.dev", referer: "https://a.dev/page", "x-ido-h-cookie": "S=9", "x-ido-h-user-agent": "UA", "x-ido-h-x-forwarded-for": "1.2.3.4", "x-ido-h-host": "evil.com", accept: "text/html" },
    }), {}, up.fetch);
    const sent = up.seen[0]!;
    expect(sent.url).toBe("https://sso.garmin.com/sso/embed");
    expect(sent.headers.get("cookie")).toBe("S=9");
    expect(sent.headers.get("user-agent")).toBe("UA");
    expect(sent.headers.get("accept")).toBe("text/html");
    expect(sent.headers.get("origin")).toBeNull();
    expect(sent.headers.get("referer")).toBeNull();
    expect(sent.headers.get("x-forwarded-for")).toBeNull();
    expect(sent.headers.get("host")).toBeNull();
    expect(res.status).toBe(200);
    expect(res.headers.get("x-ido-status")).toBe("302");
    expect(res.headers.get("x-ido-location")).toBe("https://sso.garmin.com/sso/signin?x=1");
    expect(JSON.parse(res.headers.get("x-ido-set-cookie")!)).toEqual(["A=1; Path=/; Secure", "B=2; Path=/"]);
  });

  it("exposes every x-ido-* header the browser side reads", () => {
    const client = readFileSync(join(__dirname, "../client.ts"), "utf8");
    const read = [...client.matchAll(/headers\.get\("(x-ido-[a-z-]+)"\)/g)].map((m) => m[1]);
    expect(read.length).toBeGreaterThan(0);
    for (const name of read) expect(EXPOSED).toContain(name);
  });

  it("names the requested headers in the preflight (\"*\" does not cover Authorization)", async () => {
    const pre = await handle(new Request(`${RELAY}/diauth.garmin.com/di-oauth2-service/oauth/token`, {
      method: "OPTIONS", headers: { origin: "https://a.dev", "access-control-request-headers": "authorization,content-type" },
    }), {});
    expect(pre.headers.get("access-control-allow-headers")).toBe("authorization,content-type");
  });

  it("rate-limits per caller and answers 502 when Garmin does not answer", async () => {
    const deny = { limit: async () => ({ success: false }) };
    const allow = { limit: async () => ({ success: true }) };
    const up = upstreamRecorder(() => new Response("ok"));
    const post = (env: object) => handle(new Request(`${RELAY}/sso.garmin.com/sso/signin`, { method: "POST", body: "x", headers: { origin: "https://a.dev" } }), env, up.fetch);
    expect((await post({ RATE_ALL: allow, RATE_SIGNIN: deny })).status).toBe(429);
    expect((await post({ RATE_ALL: deny, RATE_SIGNIN: allow })).status).toBe(429);
    expect(up.seen).toHaveLength(0);
    const get = await handle(new Request(`${RELAY}/sso.garmin.com/sso/embed`, { headers: { origin: "https://a.dev" } }), { RATE_ALL: allow, RATE_SIGNIN: deny }, up.fetch);
    expect(get.status).toBe(200);
    const down = await handle(new Request(`${RELAY}/sso.garmin.com/sso/embed`, { headers: { origin: "https://a.dev" } }), {}, async () => { throw new Error("down"); });
    expect(down.status).toBe(502);
    expect(down.headers.get("access-control-allow-origin")).toBe("https://a.dev");
  });
});

describe("relay client", () => {
  it("refuses hosts outside the relay's list and drops Authorization on a cross-host redirect", async () => {
    const client = createRelayClient(RELAY, (async () => new Response("")) as unknown as typeof fetch);
    await expect(client.fetch("https://evil.example.com/x")).rejects.toThrow("host not allowed");
    const sent: Request[] = [];
    const inner = (async (url: string, init?: RequestInit) => {
      sent.push(new Request(url, init));
      return sent.length === 1
        ? new Response("", { status: 200, headers: { "x-ido-status": "302", "x-ido-location": "https://connectapi.garmin.com/a-service/x" } })
        : new Response("ok");
    }) as unknown as typeof fetch;
    const c2 = createRelayClient(RELAY, inner);
    await c2.fetch("https://diauth.garmin.com/di-oauth2-service/oauth/token", { headers: { Authorization: "Basic abc" } });
    expect(sent[0]!.headers.get("authorization")).toBe("Basic abc");
    expect(sent[1]!.headers.get("authorization")).toBeNull();
  });

  it("follows redirects through the relay and keeps each host's cookies", async () => {
    const env = {};
    const garmin = upstreamRecorder((req) => {
      const path = new URL(req.url).pathname;
      if (path === "/sso/embed") {
        const h = new Headers({ location: "https://sso.garmin.com/sso/signin" });
        h.append("set-cookie", "SESSION=abc; Path=/");
        return new Response("", { status: 302, headers: h });
      }
      return new Response(`cookie=${req.headers.get("cookie")}`, { status: 200 });
    });
    const viaRelay = (url: string | URL | Request, init?: RequestInit) =>
      handle(new Request(String(url), { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), origin: "https://a.dev" } }), env, garmin.fetch);
    const client = createRelayClient(RELAY, viaRelay as typeof fetch);
    const res = await client.fetch("https://sso.garmin.com/sso/embed", { headers: { "User-Agent": "UA" } });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("cookie=SESSION=abc");
    expect(garmin.seen.map((r) => r.url)).toEqual(["https://sso.garmin.com/sso/embed", "https://sso.garmin.com/sso/signin"]);
    expect(garmin.seen[0]!.headers.get("user-agent")).toBe("UA");
    client.clear();
    await client.fetch("https://sso.garmin.com/sso/signin");
    expect(garmin.seen[2]!.headers.get("cookie")).toBeNull();
  });

  it("passes a 204 with no body through both sides (Garmin answers 204 when a day has no data yet)", async () => {
    const garmin = async () => new Response(null, { status: 204 });
    const viaRelay = (url: string | URL | Request, init?: RequestInit) =>
      handle(new Request(String(url), { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), origin: "https://a.dev" } }), {}, garmin);
    const relayed = await viaRelay(`${RELAY}/connectapi.garmin.com/hrv-service/hrv/2026-12-25`);
    expect(relayed.status).toBe(204);
    const client = createRelayClient(RELAY, viaRelay as unknown as typeof fetch);
    const res = await client.fetch("https://connectapi.garmin.com/hrv-service/hrv/2026-12-25");
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
  });

  it("matches one-label wildcard origins for preview hosts, and nothing wider", () => {
    const entry = "https://*-getido.sub.workers.dev";
    expect(originAllowed("https://ab12cd34-getido.sub.workers.dev", entry)).toBe(true);
    expect(originAllowed("https://getido.sub.workers.dev", entry)).toBe(false);
    expect(originAllowed("https://evil.dev/x-getido.sub.workers.dev", entry)).toBe(false);
    expect(originAllowed("https://a.b-getido.sub.workers.dev", entry)).toBe(false);
    expect(originAllowed("https://x-getido.sub.workers.dev.evil.dev", entry)).toBe(false);
    expect(originAllowed("https://getido.app", "https://getido.app")).toBe(true);
    expect(originAllowed("https://getido.app.evil.dev", "https://getido.app")).toBe(false);
    // Entries that would match too much match nothing.
    expect(originAllowed("https://localhost", "https://*")).toBe(false);
    expect(originAllowed("https://a-getido.b.workers.dev", "https://*-getido.*.workers.dev")).toBe(false);
    expect(originAllowed("https://ab", "https://a*")).toBe(false);
  });
});
