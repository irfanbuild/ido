// Which way in is stored with the tokens, and restore, data calls and the sync's source follow it.
// Made-up key and data (the Personal API shapes are schema-derived, not real).
import { MemoryCache } from "../../cache/index.ts";
import { createGarminAuth, ManualCookieJar, NotSignedIn, SecureStoreAdapter } from "../../garmin/auth/index.ts";
import { createPersonalAuth, PERSONAL_TOKEN_URL, SecureStorePersonalAdapter } from "../../garmin/auth/personal/index.ts";
import { dailySleep, hrvDailySummaries, userDailySummaries } from "../../garmin/data/personal/__fixtures__/schema.ts";
import { createConnection, createMethodStore, METHOD_KEY } from "../connection.ts";
import { createSession } from "../session.ts";

const KEY = "made-up-personal-key-0123456789abcdef";
const NOW = Date.parse("2026-12-02T12:00:00Z");
const GARMIN = { "ido.garmin.accessToken": "a", "ido.garmin.refreshToken": "r", "ido.garmin.expiresAt": String(NOW + 3_600_000), "ido.garmin.clientId": "c", "ido.garmin.displayName": "Old user" };

function app(o: { kv?: Map<string, string>; fetch?: (url: string) => Response | undefined } = {}) {
  const kv = o.kv ?? new Map<string, string>();
  const secure = { getItemAsync: async (k: string) => kv.get(k) ?? null, setItemAsync: async (k: string, v: string) => void kv.set(k, v), deleteItemAsync: async (k: string) => void kv.delete(k) };
  const urls: string[] = [];
  const fetch = async (url: string): Promise<Response> => {
    urls.push(url);
    const own = o.fetch?.(url);
    if (own) return own;
    const u = new URL(url);
    const json = (body: unknown) => new Response(JSON.stringify(body));
    const day = u.searchParams.get("endDate") ?? "2026-12-02";
    if (url === PERSONAL_TOKEN_URL) return new Response("made-up-bearer-0123456789");
    if (u.pathname === "/userprofile-service/userprofile/settings") return json({ displayName: "Key user" });
    if (u.pathname === "/usersummary-service/v2/dailysummaries") return json(userDailySummaries([day]));
    if (u.pathname === "/sleep-service/sleep/dailySleepSummariesByDate") return json([dailySleep(day)]);
    if (u.pathname.startsWith("/hrv-service/hrv/daily/")) return json(hrvDailySummaries(["2026-12-02"]));
    return new Response(null, { status: 204 });
  };
  const garminTokens = new SecureStoreAdapter(secure);
  const personalTokens = new SecureStorePersonalAdapter(secure);
  const connection = createConnection({
    garmin: createGarminAuth({ fetch, store: garminTokens, cookies: new ManualCookieJar(), randomBytes: (n) => new Uint8Array(n), now: () => NOW }),
    personal: createPersonalAuth({ fetch, store: personalTokens, now: () => NOW }),
    methods: createMethodStore(secure), garminTokens, personalTokens,
  });
  const cache = new MemoryCache();
  const session = createSession({
    auth: connection, peekTokens: () => connection.peek(), now: () => NOW, syncDays: 1, clock: { now: () => 0, sleep: async () => undefined },
    openCache: async () => ({ cache, clear: async () => undefined }),
  });
  return { kv, urls, connection, session, cache };
}
const settled = (s: ReturnType<typeof app>["session"]) => new Promise<void>((done) => {
  const check = () => { if (s.state.kind === "connected") done(); else setTimeout(check, 5); };
  check();
});

it("connects with a key, syncs from the Personal API and remembers the way in", async () => {
  const first = app();
  await first.session.start();
  expect(first.session.state).toEqual({ kind: "signedOut" });
  await first.session.connectKey(KEY);
  await settled(first.session);
  expect(first.session.state).toMatchObject({ kind: "connected", method: "personalKey", displayName: "Key user" });
  expect(first.kv.get(METHOD_KEY)).toBe("personalKey");
  expect(first.urls.every((u) => u.startsWith("https://personal.connectapi.garmin.com/"))).toBe(true);
  expect((await first.cache.getDailySummaries({ from: "2026-12-02", to: "2026-12-02" }))[0]).toMatchObject({ steps: 5000, sleepScore: 78, hrvLastNightAvg: 47, trainingReadiness: null });

  const again = app({ kv: first.kv });
  await again.session.start();
  await settled(again.session);
  expect(again.session.state).toMatchObject({ method: "personalKey", displayName: "Key user" });
  expect(again.urls.filter((u) => u === PERSONAL_TOKEN_URL)).toHaveLength(0); // the bearer is still good

  await again.session.disconnect();
  expect(first.kv.size).toBe(0); // the key is gone with Sign out
});

it("tokens from before there was a choice are the Garmin sign-in's", async () => {
  const { session, urls } = app({ kv: new Map(Object.entries(GARMIN)) });
  await session.start();
  await settled(session);
  expect(session.state).toMatchObject({ method: "garmin", displayName: "Old user" });
  expect(urls.every((u) => u.startsWith("https://connectapi.garmin.com/"))).toBe(true);
});

it("a key drops the Garmin tokens left behind, and a failed key leaves them", async () => {
  const bad = app({ kv: new Map(Object.entries(GARMIN)), fetch: (u) => (u === PERSONAL_TOKEN_URL ? new Response("", { status: 401 }) : undefined) });
  await expect(bad.connection.connectKey(KEY)).rejects.toMatchObject({ name: "InvalidCredentials", via: "key" });
  expect(bad.kv.size).toBe(Object.keys(GARMIN).length);
  const good = app({ kv: new Map(Object.entries(GARMIN)) });
  await good.connection.connectKey(KEY);
  expect([...good.kv.keys()].filter((k) => k.startsWith("ido.garmin."))).toEqual([]);
});

it("offline at start it stays connected by key; a refused key says so", async () => {
  const saved = () => new Map([[METHOD_KEY, "personalKey"], ["ido.personal.apiKey", KEY], ["ido.personal.accessToken", "old-bearer-0123456789"], ["ido.personal.expiresAt", "0"], ["ido.personal.displayName", "Key user"]]);
  const offline = app({ kv: saved(), fetch: () => { throw new TypeError("no network"); } });
  await offline.session.start();
  expect(offline.session.state).toMatchObject({ kind: "connected", offline: true, method: "personalKey", displayName: "Key user" });

  const revoked = app({ kv: saved(), fetch: () => new Response("", { status: 401 }) });
  await revoked.session.start();
  expect(revoked.session.state).toMatchObject({ kind: "signedOut", error: { name: "NotSignedIn", via: "key" } });
  expect((revoked.session.state as { error: unknown }).error).toBeInstanceOf(NotSignedIn);
  expect(revoked.kv.has("ido.personal.apiKey")).toBe(false);
});
