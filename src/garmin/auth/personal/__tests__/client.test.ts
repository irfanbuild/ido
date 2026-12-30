// The Personal API key sign-in against a fake fetch. The key and tokens here are made up.
import { formatDiagnostic } from "../../diagnostics.ts";
import { Blocked, HostNotAllowed, InvalidCredentials, KeyRefusedForNow, MalformedKey, Network, NotSignedIn, RateLimited } from "../../errors.ts";
import { createPersonalAuth, jwtExpiry, PERSONAL_TOKEN_URL } from "../client.ts";
import { SecureStorePersonalAdapter } from "../store.ts";

const KEY = "made-up-personal-key-0123456789abcdef";
const NOW = Date.parse("2026-12-02T12:00:00Z");
const b64 = (s: string): string => btoa(s).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwt = (exp: number | undefined, id = 1): string => `${b64('{"alg":"none"}')}.${b64(JSON.stringify({ ...(exp ? { exp: exp / 1000 } : {}), id }))}.sig`;

interface Call { url: string; method: string; authorization: string | null; accept: string | null }
function setup(o: { exchange?: (n: number) => Response; data?: (call: Call, n: number) => Response; lifetime?: number } = {}) {
  const kv = new Map<string, string>();
  const store = new SecureStorePersonalAdapter({
    getItemAsync: async (k) => kv.get(k) ?? null, setItemAsync: async (k, v) => void kv.set(k, v), deleteItemAsync: async (k) => void kv.delete(k),
  });
  const calls: Call[] = [];
  let exchanges = 0;
  let reads = 0;
  let now = NOW;
  const auth = createPersonalAuth({
    store, now: () => now,
    fetch: async (url, init) => {
      const h = new Headers(init?.headers);
      const call = { url, method: init?.method ?? "GET", authorization: h.get("authorization"), accept: h.get("accept") };
      calls.push(call);
      if (url === PERSONAL_TOKEN_URL) {
        exchanges++;
        return o.exchange?.(exchanges) ?? new Response(`${jwt(now + (o.lifetime ?? 3_600_000), exchanges)}\n`);
      }
      reads++;
      return o.data?.(call, reads) ?? new Response(JSON.stringify({ displayName: "made-up-user" }));
    },
  });
  return { auth, store, kv, calls, at: (ms: number) => { now = ms; }, exchanges: () => exchanges };
}

// Everything an error holds, as text.
const dump = (e: unknown): string => {
  const x = e as Error & { diagnostic?: Parameters<typeof formatDiagnostic>[0] };
  return [String(e), x.message, x.stack ?? "", JSON.stringify(e), JSON.stringify(Object.getOwnPropertyNames(x).map((n) => (x as unknown as Record<string, unknown>)[n])), x.diagnostic ? formatDiagnostic(x.diagnostic) : ""].join("\n");
};
const caught = async (p: Promise<unknown>): Promise<unknown> => p.then(() => { throw new Error("expected a failure"); }, (e: unknown) => e);

it("exchanges the key as the official client does, reads the profile and only then stores", async () => {
  const { auth, store, calls } = setup();
  expect(await auth.connect(`  ${KEY}\n`)).toEqual({ displayName: "made-up-user" });
  expect(calls[0]).toEqual({ url: PERSONAL_TOKEN_URL, method: "POST", authorization: `ApiKey ${KEY}`, accept: "*/*" });
  expect(calls[1]?.url).toBe("https://personal.connectapi.garmin.com/userprofile-service/userprofile/settings");
  expect(calls[1]?.authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.sig$/);
  expect(await store.get()).toEqual({ apiKey: KEY, accessToken: expect.stringMatching(/\.sig$/), expiresAt: NOW + 3_600_000, displayName: "made-up-user" });
});

it("takes the expiry from the token, capped at a day, with a default for one that has none", async () => {
  expect(jwtExpiry(jwt(NOW))).toBe(NOW);
  expect(jwtExpiry("opaque-token-without-dots")).toBeNull();
  const far = setup({ lifetime: 90 * 86_400_000 });
  await far.auth.connect(KEY);
  expect((await far.store.get())?.expiresAt).toBe(NOW + 86_400_000);
  const opaque = setup({ exchange: () => new Response("opaque-token-0123456789") });
  await opaque.auth.connect(KEY);
  expect((await opaque.store.get())?.expiresAt).toBe(NOW + 3_600_000);
  // A phone clock far ahead must not exchange before every call.
  const skewed = setup({ lifetime: -1000 });
  await skewed.auth.connect(KEY);
  await skewed.auth.authedFetch("/a-service/x");
  expect(skewed.exchanges()).toBe(1);
});

it("uses the bearer until it nears its expiry, then exchanges the stored key again", async () => {
  const { auth, store, at, exchanges, calls } = setup();
  await auth.connect(KEY);
  const first = (await store.get())!.accessToken;
  at(NOW + 3_000_000);
  expect(await auth.restore()).toEqual({ displayName: "made-up-user" });
  expect(exchanges()).toBe(1);
  at(NOW + 3_590_000); // inside the last minute
  await auth.authedFetch("/usersummary-service/x");
  expect(exchanges()).toBe(2);
  const second = (await store.get())!.accessToken;
  expect(second).not.toBe(first);
  expect(calls.at(-1)?.authorization).toBe(`Bearer ${second}`);
});

it("exchanges once on a 401 and retries once", async () => {
  const { auth, exchanges, calls } = setup({ data: (_c, n) => (n === 2 ? new Response("", { status: 401 }) : new Response(n === 1 ? '{"displayName":"u"}' : "[]")) });
  await auth.connect(KEY);
  const res = await auth.authedFetch("/a-service/x");
  expect(res.status).toBe(200);
  expect(exchanges()).toBe(2);
  expect(calls.filter((c) => c.url.endsWith("/a-service/x"))).toHaveLength(2);

  const still = setup({ data: (_c, n) => (n === 1 ? new Response('{"displayName":"u"}') : new Response("", { status: 401 })) });
  await still.auth.connect(KEY);
  expect((await still.auth.authedFetch("/a-service/x")).status).toBe(401);
  expect(still.exchanges()).toBe(2);
});

it("shares one exchange between calls that find the token expired", async () => {
  const { auth, at, exchanges } = setup();
  await auth.connect(KEY);
  at(NOW + 4_000_000);
  await Promise.all([auth.authedFetch("/a-service/1"), auth.authedFetch("/a-service/2")]);
  expect(exchanges()).toBe(2);
});

it.each([401, 403])("a key that stops working (%i) means signed out", async (status) => {
  const { auth, store, at } = setup({ exchange: (n) => (n === 1 ? new Response(jwt(NOW + 3_600_000)) : new Response("no", { status })) });
  await auth.connect(KEY);
  at(NOW + 4_000_000);
  const error = await caught(auth.authedFetch("/a-service/x"));
  expect(error).toBeInstanceOf(NotSignedIn);
  expect((error as NotSignedIn).via).toBe("key");
  expect(dump(error)).not.toContain(KEY);
  // A 401 drops the key from the device; a 403 may pass, so it stays and says so.
  expect((await store.get()) === null).toBe(status === 401);
  expect(error instanceof KeyRefusedForNow).toBe(status === 403);
  if (status === 403) expect((error as Error).message).toBe("Garmin refused your Personal API key for now. Try again later, or create a new key if it keeps happening.");
});

it.each([
  ["401", () => new Response(`bad key ${KEY}`, { status: 401 }), InvalidCredentials],
  ["403", () => new Response(`bad key ${KEY}`, { status: 403 }), InvalidCredentials],
  ["429", () => new Response("", { status: 429, headers: { "retry-after": "30" } }), RateLimited],
  ["500", () => new Response(KEY, { status: 500 }), Network],
  ["a challenge", () => new Response(`<title>Just a moment</title>${KEY}`, { status: 403 }), Blocked],
  ["another refusal", () => new Response(`<title>Refused key=${KEY} ${KEY}</title>`, { status: 404 }), Blocked],
  ["a page instead of a token", () => new Response(`<html>${KEY}</html>`), Blocked],
  ["the key echoed back", () => new Response(KEY), Blocked],
])("on %s the error is typed, holds no key, and nothing is stored", async (_n, exchange, type) => {
  const { auth, kv } = setup({ exchange });
  const error = await caught(auth.connect(KEY));
  expect(error).toBeInstanceOf(type);
  expect(dump(error)).not.toContain(KEY);
  expect(kv.size).toBe(0);
});

it("a fetch that fails, even quoting the key, becomes Network", async () => {
  const store = new SecureStorePersonalAdapter({ getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined });
  const auth = createPersonalAuth({ store, now: () => NOW, fetch: async () => { throw new TypeError(`bad header ApiKey ${KEY}`); } });
  const error = await caught(auth.connect(KEY));
  expect(error).toBeInstanceOf(Network);
  expect(dump(error)).not.toContain(KEY);
});

it("a refused profile read keeps the key and token out of the error", async () => {
  let token = "";
  const { auth, kv } = setup({ data: (c) => { token = c.authorization!.slice(7); return new Response(`<title>${KEY} ${token}</title>`, { status: 404 }); } });
  const error = await caught(auth.connect(KEY));
  expect(dump(error)).not.toContain(KEY);
  expect(dump(error)).not.toContain(token);
  expect(kv.size).toBe(0);
});

it.each(["", "short", "two words in a key", `${KEY}\nX-Other: 1`, "kéy-with-accent-123"])("never sends %j", async (bad) => {
  const { auth, calls } = setup();
  const error = await caught(auth.connect(bad));
  expect(error).toBeInstanceOf(MalformedKey);
  expect(error).toBeInstanceOf(InvalidCredentials);
  expect((error as Error).message).toBe("That does not look like a Personal API key. Copy it again from Garmin Connect.");
  expect(calls).toHaveLength(0);
});

it("trims the spaces and line breaks a paste brings", async () => {
  const { auth, calls } = setup();
  await auth.connect(`\r\n\t ${KEY} \r\n`);
  expect(calls[0]?.authorization).toBe(`ApiKey ${KEY}`);
});

it("a renewal begun for the old key is not shared after a new connect", async () => {
  const kv = new Map<string, string>();
  const store = new SecureStorePersonalAdapter({ getItemAsync: async (k) => kv.get(k) ?? null, setItemAsync: async (k, v) => void kv.set(k, v), deleteItemAsync: async (k) => void kv.delete(k) });
  await store.set({ apiKey: KEY, accessToken: "old-token-0123456789", expiresAt: 0, displayName: "u" });
  const NEW = `${KEY}-new`;
  let release: (r: Response) => void = () => undefined;
  const held = new Promise<Response>((r) => { release = r; });
  let now = NOW;
  const sent: string[] = [];
  const auth = createPersonalAuth({ store, now: () => now, fetch: async (url, init) => {
    const authorization = new Headers(init?.headers).get("authorization")!;
    if (url !== PERSONAL_TOKEN_URL) return new Response('{"displayName":"u"}');
    sent.push(authorization);
    return authorization === `ApiKey ${KEY}` ? held : new Response(jwt(now + 3_600_000, sent.length));
  } });
  const old = caught(auth.restore());
  await new Promise((r) => setTimeout(r, 0));
  await auth.connect(NEW);
  now = NOW + 4_000_000; // the new bearer has expired too
  expect((await auth.authedFetch("/a-service/x")).status).toBe(200);
  expect(sent).toEqual([`ApiKey ${KEY}`, `ApiKey ${NEW}`, `ApiKey ${NEW}`]);
  release(new Response(jwt(now + 3_600_000)));
  expect(await old).toBeInstanceOf(NotSignedIn);
  expect((await store.get())?.apiKey).toBe(NEW);
});

it("only talks to the Personal API host", async () => {
  const { auth, calls } = setup();
  await auth.connect(KEY);
  calls.length = 0;
  for (const path of ["//evil.example/x", "https://evil.example/x", "a-service/x", "/a\\b"]) await expect(auth.authedFetch(path)).rejects.toBeInstanceOf(HostNotAllowed);
  expect(calls).toHaveLength(0);
  const redirected = setup({ data: () => Object.defineProperty(new Response("{}"), "url", { value: "https://evil.example/x" }) });
  await expect(redirected.auth.connect(KEY)).rejects.toBeInstanceOf(HostNotAllowed);
});

it("logout removes the key, and an exchange still in flight stores nothing", async () => {
  let release: (r: Response) => void = () => undefined;
  const gate = new Promise<Response>((r) => { release = r; });
  const kv = new Map<string, string>();
  const store = new SecureStorePersonalAdapter({ getItemAsync: async (k) => kv.get(k) ?? null, setItemAsync: async (k, v) => void kv.set(k, v), deleteItemAsync: async (k) => void kv.delete(k) });
  await store.set({ apiKey: KEY, accessToken: "old-token-0123456789", expiresAt: 0, displayName: "u" });
  const auth = createPersonalAuth({ store, now: () => NOW, fetch: async () => gate });
  const pending = caught(auth.restore());
  await new Promise((r) => setTimeout(r, 0));
  await auth.logout();
  release(new Response(jwt(NOW + 3_600_000)));
  expect(await pending).toBeInstanceOf(NotSignedIn);
  expect(kv.size).toBe(0);
});
