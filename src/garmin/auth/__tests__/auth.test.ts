import { createGarminAuth, Blocked, HostNotAllowed, InvalidCredentials, ManualCookieJar, MfaInvalid, MfaRequired, Network, NotSignedIn, PlatformCookieJar, RateLimited, SecureStoreAdapter, formatDiagnostic } from "../index.ts";
import { DI_CLIENT_IDS, SIGNIN_DELAY_MS } from "../client.ts";
import { MFA_CODE, PASSWORD, TICKET, USERNAME } from "../__fixtures__/pages.ts";
import { fakeGarmin, type FakeOptions } from "../__fixtures__/fakeGarmin.ts";

function setup(o: FakeOptions, map = new Map<string, string>()) {
  const fake = fakeGarmin(o);
  let now = 1_800_000_000_000;
  const sleeps: number[] = [];
  const store = new SecureStoreAdapter({
    getItemAsync: async (k) => map.get(k) ?? null,
    setItemAsync: async (k, v) => void map.set(k, v),
    deleteItemAsync: async (k) => void map.delete(k),
  });
  const auth = createGarminAuth({
    fetch: fake.fetch, store, cookies: o.cookies === "native" ? new PlatformCookieJar() : new ManualCookieJar(),
    randomBytes: (n) => new Uint8Array(n).map((_, i) => i + 1), now: () => now, sleep: async (ms) => void sleeps.push(ms),
  });
  return { auth, fake, map, store, sleeps, advance: (ms: number) => void (now += ms) };
}
const creds = { username: USERNAME, password: PASSWORD };
const code = async () => MFA_CODE;

describe("Buffer-free runtime", () => {
  it("has no Buffer in the test realm", () => expect(typeof Buffer).toBe("undefined"));
});

describe.each(["native", "manual"] as const)("sign-in flow, %s cookie jar", (cookies) => {
  it("signs in without MFA and stores DI tokens", async () => {
    const { auth, map, fake } = setup({ cookies });
    expect(await auth.login(creds)).toEqual({ displayName: "Test User" });
    expect(map.get("ido.garmin.accessToken")).toBe("AT-1");
    expect(map.get("ido.garmin.refreshToken")).toBe("RT-1");
    expect(map.get("ido.garmin.clientId")).toBe(DI_CLIENT_IDS[0]);
    expect(fake.calls).toEqual([
      "GET sso.garmin.com/sso/embed", "GET sso.garmin.com/sso/signin", "POST sso.garmin.com/sso/signin",
      "POST diauth.garmin.com/di-oauth2-service/oauth/token", "GET connectapi.garmin.com/userprofile-service/socialProfile",
    ]);
  });
  it("signs in with an authenticator-app MFA code", async () => {
    const { auth, fake } = setup({ cookies, mfa: "totp" });
    expect(await auth.login(creds, code)).toEqual({ displayName: "Test User" });
    expect(fake.mfaCodeRequested()).toBe(false);
  });
  it("asks Garmin to send an email code, then signs in", async () => {
    const { auth, fake } = setup({ cookies, mfa: "email" });
    expect(await auth.login(creds, code)).toEqual({ displayName: "Test User" });
    expect(fake.mfaCodeRequested()).toBe(true);
  });
});

describe("what the requests look like", () => {
  it("sends browser headers and the widget Referers, and waits between the form and the POST", async () => {
    const s = setup({ cookies: "native" });
    await s.auth.login(creds);
    const [embed, page, post, di, profile] = s.fake.requests.map((r) => new Headers(r.init.headers));
    for (const h of [embed, page, post]) {
      expect(h?.get("user-agent")).toMatch(/^Mozilla\/5\.0 .*Chrome\//);
      expect(h?.get("accept-language")).toBe("en-US,en;q=0.9");
    }
    expect(page?.get("referer")).toBe("https://sso.garmin.com/sso/embed");
    expect(post?.get("referer")).toBe(s.fake.requests[1]?.url);
    expect(s.sleeps).toHaveLength(1);
    expect(s.sleeps[0]).toBeGreaterThanOrEqual(SIGNIN_DELAY_MS.min);
    expect(s.sleeps[0]).toBeLessThanOrEqual(SIGNIN_DELAY_MS.max);
    expect(di?.get("user-agent")).toBe("GCM-Android-5.23");
    expect(di?.get("authorization")).toBe(`Basic ${btoa(`${DI_CLIENT_IDS[0]}:`)}`);
    expect(profile?.get("authorization")).toBe("Bearer AT-1");
  });
  it("trims the username and sends it once", async () => {
    const s = setup({ cookies: "native" });
    await s.auth.login({ username: `  ${USERNAME} `, password: PASSWORD });
    expect(new URLSearchParams(String(s.fake.requests[2]?.init.body)).get("username")).toBe(USERNAME);
  });
  it("tries the next DI client id when one is refused, and keeps the one that worked", async () => {
    const s = setup({ cookies: "native", diRefusedFor: [DI_CLIENT_IDS[0]!] });
    await s.auth.login(creds);
    expect(s.map.get("ido.garmin.clientId")).toBe(DI_CLIENT_IDS[1]);
  });
});

describe("empty or rejected credentials are InvalidCredentials, never Blocked", () => {
  it.each([
    ["empty username", { username: "", password: PASSWORD }],
    ["blank username", { username: "   ", password: PASSWORD }],
    ["empty password", { username: USERNAME, password: "" }],
  ])("%s is refused before any request", async (_n, c) => {
    const s = setup({ cookies: "native" });
    await expect(s.auth.login(c)).rejects.toBeInstanceOf(InvalidCredentials);
    expect(s.fake.calls).toEqual([]);
  });
  it.each([
    ["a 401 on the credential POST", { submitStatus: 401 }],
    ["a page titled as invalid", { wrongTitle: "Invalid sign in" }],
    ["the form served again", {}],
  ] as [string, Partial<FakeOptions>][])("%s", async (_n, o) => {
    const err = await setup({ cookies: "native", ...o }).auth.login({ username: "nobody@example.invalid", password: "wrong-SENTINEL-77" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvalidCredentials);
  });
  it("an MFA page with the sign-in page's title asks for a code, not InvalidCredentials", async () => {
    await expect(setup({ cookies: "native", mfa: "email-same-title" }).auth.login(creds)).rejects.toBeInstanceOf(MfaRequired);
  });
});

const cases: [string, Partial<FakeOptions>, "nocb" | "badcode" | undefined, unknown][] = [
  ["wrong password", {}, undefined, InvalidCredentials],
  ["MFA needed and no callback", { mfa: "totp" }, "nocb", MfaRequired],
  ["wrong MFA code", { mfa: "totp" }, "badcode", MfaInvalid],
  ["429 on sign-in", { signin429: true }, undefined, RateLimited],
  ["429 on the MFA request", { mfa: "totp", mfa429: true }, undefined, RateLimited],
  ["challenge page, 403", { challenge: "403" }, undefined, Blocked],
  ["challenge page, 200", { challenge: "200" }, undefined, Blocked],
  ["challenge in place of the sign-in form", { signinPageChallenge: true }, undefined, Blocked],
  ["locked account", { locked: true }, undefined, Blocked],
  ["every DI client id refused", { diRefusedFor: DI_CLIENT_IDS }, undefined, Blocked],
  ["redirect to another host", { redirectSsoTo: "https://evil.example/landing" }, undefined, HostNotAllowed],
];
describe("failures never leak the password, username, ticket or tokens", () => {
  it.each(cases)("%s", async (name, o, mode, errorClass) => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    const { auth, map } = setup({ cookies: "native", ...o });
    const password = name === "wrong password" ? "wrong-SENTINEL-77" : PASSWORD;
    const cb = mode === "nocb" ? undefined : mode === "badcode" ? async () => "000000" : code;
    const err = await auth.login({ username: USERNAME, password }, cb).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(errorClass);
    const diag = err instanceof Blocked && err.diagnostic ? formatDiagnostic(err.diagnostic) : "";
    const seen = [String((err as Error).message), String((err as Error).stack), JSON.stringify(err), diag, ...map.values(), ...spies.flatMap((s) => s.mock.calls.flat().map(String))].join("\n");
    for (const secret of [password, USERNAME, encodeURIComponent(USERNAME), TICKET, "GUID-FIXTURE-9f8e7d", "CSRF-FIXTURE"]) expect(seen).not.toContain(secret);
    expect(map.size).toBe(0);
    spies.forEach((s) => s.mockRestore());
  });
  it("reports retry-after on a 429", async () => {
    const err = await setup({ cookies: "native", signin429: true }).auth.login(creds).catch((e: unknown) => e);
    expect((err as RateLimited).retryAfterSeconds).toBe(30);
  });
  it("never puts the password in a stored value on success", async () => {
    const { auth, map } = setup({ cookies: "native", mfa: "totp" });
    await auth.login(creds, code);
    expect([...map.values()].join("\n")).not.toContain(PASSWORD);
  });
});

describe("Blocked carries a diagnostic", () => {
  const blocked = async (o: Partial<FakeOptions>) => {
    const err = await setup({ cookies: "native", ...o }).auth.login(creds).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Blocked);
    return (err as Blocked).diagnostic!;
  };
  it("a Cloudflare page on the credential POST", async () => {
    expect(await blocked({ challenge: "403" })).toEqual({
      step: "sso-signin-submit", host: "sso.garmin.com", path: "/sso/signin", status: 403, kind: "cloudflare", server: "cloudflare", cfRay: true, excerpt: "Just a moment...",
    });
  });
  it("a Cloudflare page in place of the sign-in form", async () => {
    expect(await blocked({ signinPageChallenge: true })).toMatchObject({ step: "sso-signin-page", status: 403, kind: "cloudflare" });
  });
  it("a locked account, with the email removed", async () => {
    const d = await blocked({ locked: true });
    expect(d).toMatchObject({ step: "sso-signin-submit", status: 200, kind: "account-locked", excerpt: "Account Locked" });
  });
  it("a bare 403 on the credential POST", async () => {
    expect(await blocked({ submitStatus: 403 })).toMatchObject({ step: "sso-signin-submit", kind: "http-403", excerpt: "refused" });
  });
  it("the DI exchange refused for every client id", async () => {
    const d = await blocked({ diRefusedFor: DI_CLIENT_IDS });
    expect(d).toMatchObject({ step: "di-exchange", host: "diauth.garmin.com", status: 401, kind: "http-status" });
    expect(d.excerpt).not.toContain(TICKET);
  });
  it("formats one field per line", async () => {
    expect(formatDiagnostic(await blocked({ challenge: "200" }))).toBe(
      'step: sso-signin-submit\nhost: sso.garmin.com\npath: /sso/signin\nHTTP 200\nkind: cloudflare\nserver: cloudflare\ncf-ray: yes\nexcerpt: "Just a moment..."');
  });
});

describe("restore, refresh, logout", () => {
  it("restore() with an empty store is NotSignedIn", async () => {
    await expect(setup({ cookies: "native" }).auth.restore()).rejects.toBeInstanceOf(NotSignedIn);
  });
  it("restores from stored tokens without the password", async () => {
    const first = setup({ cookies: "native" });
    await first.auth.login(creds);
    const second = setup({ cookies: "native" }, first.map);
    expect(await second.auth.restore()).toEqual({ displayName: "Test User" });
    expect(second.fake.calls).toEqual([]);
  });
  it("refreshes silently with the refresh token when the access token has expired", async () => {
    const s = setup({ cookies: "native" });
    await s.auth.login(creds);
    s.advance(2 * 3600 * 1000);
    const res = await s.auth.authedFetch("/usersummary-service/usersummary/daily/Test%20User?calendarDate=2026-12-05");
    expect((await res.json()).totalSteps).toBe(4321);
    expect(s.fake.accessTokensIssued()).toBe(2);
    expect(s.map.get("ido.garmin.accessToken")).toBe("AT-2");
    expect(s.map.get("ido.garmin.refreshToken")).toBe("RT-2");
  });
  it("restore() refreshes an expired token", async () => {
    const s = setup({ cookies: "native" });
    await s.auth.login(creds);
    s.advance(2 * 3600 * 1000);
    await s.auth.restore();
    expect(s.fake.accessTokensIssued()).toBe(2);
  });
  it("a rejected refresh token is NotSignedIn and clears the store", async () => {
    let status = 200;
    const s = setup({ cookies: "native", refreshStatus: () => status });
    await s.auth.login(creds);
    status = 401;
    await expect(s.auth.refresh()).rejects.toBeInstanceOf(NotSignedIn);
    expect(s.map.size).toBe(0);
  });
  it("a network failure on refresh keeps the stored session", async () => {
    let status = 200;
    const s = setup({ cookies: "native", refreshStatus: () => status });
    await s.auth.login(creds);
    status = 503;
    await expect(s.auth.refresh()).rejects.toBeInstanceOf(Network);
    expect(s.map.size).toBe(5);
  });
  it("logout() clears the store", async () => {
    const s = setup({ cookies: "native" });
    await s.auth.login(creds);
    await s.auth.logout();
    expect(s.map.size).toBe(0);
    await expect(s.auth.restore()).rejects.toBeInstanceOf(NotSignedIn);
  });
});

describe("authedFetch host rules", () => {
  it.each(["https://evil.example/x", "//evil.example/x", "http://connectapi.garmin.com/x", "relative", "/\\evil.example"])("rejects %s", async (path) => {
    const s = setup({ cookies: "native" });
    await s.auth.login(creds);
    const before = s.fake.calls.length;
    await expect(s.auth.authedFetch(path)).rejects.toBeInstanceOf(HostNotAllowed);
    expect(s.fake.calls.length).toBe(before);
  });
});
