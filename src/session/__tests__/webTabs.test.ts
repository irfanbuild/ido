// Two tabs of one browser: what a sign-in or disconnect in one does to the other. A stub Garmin, fake
// storage and a fake Web Locks API; nothing reaches the network.
import { IdbCache } from "../../cache/idbCache.ts";
import { createGarminAuth, InvalidCredentials, Network, SecureStoreAdapter, type Tokens } from "../../garmin/auth/index.ts";
import { fakeIndexedDb, fakeLocalStorage } from "../../web/__tests__/fakeIdb.ts";
import { openIdbStore } from "../../web/idb.ts";
import { createPersonalAuth, SecureStorePersonalAdapter } from "../../garmin/auth/personal/index.ts";
import { createConnection, createMethodStore, METHOD_KEY } from "../connection.ts";
import { createWebAuth, REFRESH_LOCK, type Locks } from "../webAuth.ts";
import { createTabSignal } from "../webTabs.ts";
import { createWebSecureStore } from "../webTokens.ts";

const NOW = 1_000_000_000;
const expired: Tokens = { accessToken: "old", refreshToken: "r1", expiresAt: 0, clientId: "c", displayName: "Sam" };

function fakeLocks(): Locks & { names: string[] } {
  let tail: Promise<unknown> = Promise.resolve();
  const names: string[] = [];
  return {
    names,
    request<T>(name: string, run: () => Promise<T>): Promise<T> {
      names.push(name);
      const next = tail.then(run, run);
      tail = next.catch(() => undefined);
      return next;
    },
  };
}

// A browser: one IndexedDB, one lock manager, any number of tabs.
function browser() {
  const idb = fakeIndexedDb();
  const local = fakeLocalStorage();
  const locks = fakeLocks();
  const calls: string[] = [];
  let answer: () => Promise<void> = async () => undefined;
  const tab = () => {
    const tokens = createWebSecureStore(() => openIdbStore("ido-tokens", idb.factory), () => local);
    const store = new SecureStoreAdapter(tokens);
    const garmin = createGarminAuth({
      store, now: () => NOW, randomBytes: (n) => new Uint8Array(n), cookies: { prepare: (_u, i) => i, absorb: () => undefined, clear: () => undefined },
      fetch: async (url) => {
        calls.push(url.includes("diauth") ? "refresh" : "data");
        await answer();
        return url.includes("diauth")
          ? new Response(JSON.stringify({ access_token: "new", refresh_token: "r2", expires_in: 3600 }))
          : new Response("{}");
      },
    });
    const announced = jest.fn();
    const auth = createWebAuth({ auth: garmin, tokens, locks, tabs: { announce: announced, onOtherTab: () => undefined }, cache: { owner: async () => "Sam", handOver: async () => undefined }, signedIn: () => undefined });
    return { tokens, store, auth, announced };
  };
  return { idb, locks, calls, tab, holdAnswers(wait: Promise<void>) { answer = () => wait; } };
}

describe("tokens across tabs", () => {
  it("refreshes once when two tabs find the tokens expired together", async () => {
    const b = browser();
    const one = b.tab();
    const two = b.tab();
    await one.store.set(expired);
    await Promise.all([one.auth.restore(), two.auth.authedFetch("/x")]);
    expect(b.calls).toEqual(["refresh", "data"]);
    expect(b.locks.names).toEqual([REFRESH_LOCK, REFRESH_LOCK]);
  });

  it("does not let a refresh in flight write tokens back after another tab disconnects", async () => {
    const b = browser();
    const one = b.tab();
    const two = b.tab();
    await one.store.set(expired);
    let release = (): void => undefined;
    b.holdAnswers(new Promise((resolve) => { release = resolve; }));
    const refreshing = expect(one.auth.restore()).rejects.toThrow("signed out in another tab");
    while (b.calls.length === 0) await new Promise((r) => setTimeout(r, 0));
    await two.auth.logout();
    release();
    await refreshing;
    expect([...(b.idb.databases.get("ido-tokens")?.keys() ?? [])]).toEqual(["ido.generation"]);
    expect(two.announced).toHaveBeenCalled();
  });

  it("a tab left behind neither reads nor deletes the next sign-in's tokens", async () => {
    const b = browser();
    const stale = b.tab();
    const fresh = b.tab();
    await stale.store.set(expired);
    await fresh.tokens.newGeneration();
    await fresh.store.set({ ...expired, displayName: "Alex" });
    expect(await stale.store.get()).toBeNull();
    await stale.store.clear();
    await expect(stale.store.set(expired)).rejects.toThrow("another tab");
    expect((await fresh.store.get())?.displayName).toBe("Alex");
  });
});

describe("a change of the way in across tabs", () => {
  it("stops the other tab, which can no longer write the old tokens back", async () => {
    const idb = fakeIndexedDb();
    const local = fakeLocalStorage();
    const wiped: string[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => { release = r; });
    const tab = () => {
      const tokens = createWebSecureStore(() => openIdbStore("ido-tokens", idb.factory), () => local);
      const garminTokens = new SecureStoreAdapter(tokens);
      const personalTokens = new SecureStorePersonalAdapter(tokens);
      const garmin = createGarminAuth({
        store: garminTokens, now: () => NOW, randomBytes: (n) => new Uint8Array(n), cookies: { prepare: (_u, i) => i, absorb: () => undefined, clear: () => undefined },
        fetch: async () => { await held; return new Response(JSON.stringify({ access_token: "new", refresh_token: "r2", expires_in: 3600 })); },
      });
      const personal = createPersonalAuth({
        store: personalTokens, now: () => NOW,
        fetch: async (url) => new Response(url.endsWith("/token") ? "made-up-bearer-0123456789" : JSON.stringify({ displayName: "Sam" })),
      });
      const methods = createMethodStore(tokens);
      const connection = createConnection({ garmin, personal, methods, garminTokens, personalTokens });
      const announce = jest.fn();
      const auth = createWebAuth({
        auth: connection, tokens, way: { stored: methods.get, tidy: connection.tidy }, locks: undefined, tabs: { announce, onOtherTab: () => undefined },
        cache: { owner: async () => "Sam", handOver: async (name) => void wiped.push(name) }, signedIn: () => undefined,
      });
      return { auth, garminTokens, announce };
    };
    const one = tab();
    await one.garminTokens.set(expired);
    const refreshing = one.auth.restore().catch((e: unknown) => e);
    await new Promise((r) => setTimeout(r, 0));
    const two = tab();
    await two.auth.connectKey!("made-up-personal-key-0123456789");
    expect(two.announce).toHaveBeenCalled();
    release();
    expect(await refreshing).toBeInstanceOf(Error);
    const kept = [...idb.databases.get("ido-tokens")!.keys()];
    expect(kept.filter((k) => k.startsWith("ido.garmin."))).toEqual([]);
    expect(idb.databases.get("ido-tokens")!.get(METHOD_KEY)).toBe("personalKey");
    expect(wiped).toEqual([]); // the same person keeps their days

    const again = tab();
    await again.auth.connectKey!("made-up-personal-key-0123456789");
    expect(again.announce).not.toHaveBeenCalled(); // the same way in again stops nobody
  });
});

describe("sign-in and the cached days", () => {
  function setup(owner: string | null, login: () => Promise<{ displayName: string }> = async () => ({ displayName: "Alex" })) {
    const order: string[] = [];
    const auth = createWebAuth({
      auth: {
        login: async () => { order.push("login"); return login(); }, restore: async () => ({ displayName: "Alex" }),
        logout: async () => void order.push("logout"), authedFetch: async () => new Response("{}"),
      },
      tokens: { adopt: async () => void order.push("adopt"), newGeneration: async () => void order.push("generation") },
      tabs: { announce: () => void order.push("announce"), onOtherTab: () => undefined },
      cache: { owner: async () => owner, handOver: async (name) => void order.push(`wipe for ${name}`) },
      locks: undefined, signedIn: () => void order.push("persist"),
    });
    return { order, signIn: () => auth.login({ username: "a@example.com", password: "not-real" }), auth };
  }

  it.each([["someone else", "Sam"], ["nobody", null]])("empties a cache that was %s's, once the password is accepted", async (_who, owner) => {
    const s = setup(owner);
    await s.signIn();
    expect(s.order).toEqual(["adopt", "login", "generation", "announce", "wipe for Alex", "persist"]);
  });

  it("keeps the history and the other tabs when the same person signs in again", async () => {
    const s = setup("Alex");
    await s.signIn();
    expect(s.order).toEqual(["adopt", "login", "persist"]);
  });

  it("changes nothing on a wrong password", async () => {
    const s = setup("Sam", async () => { throw new InvalidCredentials(); });
    await expect(s.signIn()).rejects.toThrow(InvalidCredentials);
    expect(s.order).toEqual(["adopt", "login"]);
  });

  it("checks the owner on restore as well", async () => {
    const s = setup("Sam");
    await s.auth.restore();
    expect(s.order).toEqual(["generation", "announce", "wipe for Alex"]);
  });

  it("only names a cache with no owner on restore, leaving the other tabs alone", async () => {
    const s = setup(null);
    await s.auth.restore();
    expect(s.order).toEqual(["wipe for Alex"]);
  });
});

it("frees the lock when a relay call never answers", async () => {
  const idb = fakeIndexedDb();
  const locks = fakeLocks();
  const tokens = createWebSecureStore(() => openIdbStore("ido-tokens", idb.factory), () => undefined);
  const store = new SecureStoreAdapter(tokens);
  let hung = true;
  const garmin = createGarminAuth({
    store, now: () => NOW, randomBytes: (n) => new Uint8Array(n), cookies: { prepare: (_u, i) => i, absorb: () => undefined, clear: () => undefined },
    fetch: () => (hung ? new Promise<Response>(() => undefined) : Promise.resolve(new Response("{}"))),
  });
  const auth = createWebAuth({
    auth: garmin, tokens, locks, tabs: { announce: () => undefined, onOtherTab: () => undefined },
    cache: { owner: async () => "Sam", handOver: async () => undefined }, signedIn: () => undefined, lockTimeoutMs: 20,
  });
  await store.set({ ...expired, expiresAt: NOW + 3_600_000 });
  const stuck = auth.authedFetch("/x");
  const waiting = expect(stuck).rejects.toThrow(Network);
  await waiting;
  hung = false;
  expect((await auth.authedFetch("/y")).status).toBe(200);
});

it("a wipe in one tab stops another tab writing the deleted data back", async () => {
  const idb = fakeIndexedDb();
  const open = async () => IdbCache.open(await openIdbStore("ido-cache", idb.factory));
  const stale = await open();
  const other = await open();
  await other.clear();
  await expect(stale.setSyncState("last_synced_date", "2026-12-01")).rejects.toThrow("another tab");
  expect(await (await open()).getSyncState("last_synced_date")).toBeNull();
  await stale.clear(); // its own wipe, at its next sign-in, brings it up to date
  await stale.setSyncState("last_synced_date", "2026-12-02");
  expect(await (await open()).getSyncState("last_synced_date")).toBe("2026-12-02");
});

describe("tab signal", () => {
  it("uses BroadcastChannel", () => {
    const posted: unknown[] = [];
    let channel: { onmessage?: () => void } = {};
    class Channel { onmessage?: () => void; constructor() { channel = this; } postMessage(m: unknown) { posted.push(m); } }
    const signal = createTabSignal({ BroadcastChannel: Channel as unknown as typeof BroadcastChannel });
    const heard = jest.fn();
    signal.onOtherTab(heard);
    signal.announce();
    channel.onmessage?.();
    expect([posted.length, heard.mock.calls.length]).toEqual([1, 1]);
  });

  it("falls back to the storage event, for its own key only", () => {
    const local = fakeLocalStorage();
    let fire: (e: { key: string | null }) => void = () => undefined;
    const signal = createTabSignal({ localStorage: local, addEventListener: (_t, l) => { fire = l; } });
    const heard = jest.fn();
    signal.onOtherTab(heard);
    signal.announce();
    const [key] = [...local.data.keys()];
    fire({ key: "ido.pref.theme" });
    fire({ key: key! });
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
