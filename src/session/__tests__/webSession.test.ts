// The browser bindings against a stub relay: nothing reaches the network.
import { fakeIndexedDb, fakeLocalStorage } from "../../web/__tests__/fakeIdb.ts";
import { DEFAULT_RELAY_URL, RELAY_URL } from "../../web/relayUrl.ts";
import { createNativeSession, openWebCache } from "../native.web.ts";

const g = globalThis as Record<string, unknown>;

it("signs in through the relay, never to Garmin directly", async () => {
  g.indexedDB = fakeIndexedDb().factory;
  g.localStorage = fakeLocalStorage();
  const seen: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) => { seen.push(url); return new Response("", { status: 429 }); }) as typeof fetch;
  try {
    const session = createNativeSession();
    await session.start();
    expect(session.state.kind).toBe("signedOut");
    await session.signIn({ username: "someone@example.com", password: "not-real" });
    expect(session.state).toMatchObject({ kind: "signedOut", error: { name: "RateLimited" } });
    expect(seen).toHaveLength(1);
    expect(RELAY_URL).toBe(DEFAULT_RELAY_URL);
    expect(seen[0]?.startsWith(`${RELAY_URL}/sso.garmin.com/sso/embed?`)).toBe(true);
  } finally {
    globalThis.fetch = realFetch;
    delete g.indexedDB;
    delete g.localStorage;
  }
});

it("a wrong or refused password leaves the cached days alone", async () => {
  const idb = fakeIndexedDb();
  g.indexedDB = idb.factory;
  g.localStorage = fakeLocalStorage();
  const cache = await openWebCache();
  await cache.cache.setSyncState("owner", "Sam");
  await cache.cache.upsertDailySummary({ date: "2026-12-01" } as Parameters<typeof cache.cache.upsertDailySummary>[0]);
  const before = [...idb.databases.get("ido-cache-v1")!];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("", { status: 429 })) as typeof fetch;
  try {
    const session = createNativeSession();
    await session.start();
    await session.signIn({ username: "someone@example.com", password: "not-real" });
    expect(session.state.kind).toBe("signedOut");
    expect([...idb.databases.get("ido-cache-v1")!]).toEqual(before);
    expect(idb.databases.get("ido-tokens")?.size ?? 0).toBe(0);
  } finally {
    globalThis.fetch = realFetch;
    delete g.indexedDB;
    delete g.localStorage;
  }
});

it("connects a Personal API key through the relay, and Sign out removes it", async () => {
  const idb = fakeIndexedDb();
  g.indexedDB = idb.factory;
  g.localStorage = fakeLocalStorage();
  const seen: { url: string; authorization: string | null }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    seen.push({ url, authorization: new Headers(init?.headers).get("authorization") });
    if (url.endsWith("/personal-api-key/token")) return new Response("made-up-bearer-0123456789");
    if (url.endsWith("/userprofile/settings")) return new Response(JSON.stringify({ displayName: "Key user" }));
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    const session = createNativeSession();
    await session.start();
    await session.connectKey("made-up-personal-key-0123456789");
    expect(session.state).toMatchObject({ method: "personalKey", displayName: "Key user" });
    expect(seen[0]).toEqual({ url: `${RELAY_URL}/personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token`, authorization: "ApiKey made-up-personal-key-0123456789" });
    expect(seen.every((c) => c.url.startsWith(`${RELAY_URL}/personal.connectapi.garmin.com/`))).toBe(true);
    await session.disconnect();
    expect(session.state).toMatchObject({ kind: "signedOut", removed: true });
    expect([...idb.databases.get("ido-tokens")!.keys()]).toEqual(["ido.generation"]);
  } finally {
    globalThis.fetch = realFetch;
    delete g.indexedDB;
    delete g.localStorage;
  }
});
