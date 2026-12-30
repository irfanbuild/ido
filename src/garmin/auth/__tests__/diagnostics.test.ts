import { diagnose, excerpt, kindOf, scrub } from "../diagnostics.ts";

const res = (status: number, headers: Record<string, string> = {}, url = "https://sso.garmin.com/sso/signin") => {
  const r = new Response("", { status, headers });
  Object.defineProperty(r, "url", { value: url });
  return r;
};

describe("scrub", () => {
  it.each([
    ["an email", "Signed in as someone.else+x@example.org today", "someone.else"],
    ["an encoded email", "username=me%40example.org", "example.org"],
    ["a ticket", "redirect to embed?ticket=ST-0123-abcdef-cas", "ST-0123"],
    ["a token pair", "oauth_token=abc123&oauth_token_secret=def456", "abc123"],
    ["a JSON token", '{"access_token":"eyJhbGciOi.fake","refresh_token":"r-1"}', "eyJhbGciOi"],
    ["a value attribute", '<input name="_csrf" value="CSRF-SHORT"/>', "CSRF-SHORT"],
    ["a bearer header", "Authorization: Bearer abc.def", "abc.def"],
    ["a long opaque string", "id 0123456789abcdef0123456789abcdef end", "0123456789abcdef"],
  ])("removes %s", (_n, input, secret) => expect(scrub(input)).not.toContain(secret));
  it("removes given secrets anywhere", () => expect(scrub("hello hunter2 world", ["hunter2"])).toBe("hello [redacted] world"));
  it("keeps ordinary words", () => expect(scrub("Just a moment...")).toBe("Just a moment..."));
});

describe("excerpt", () => {
  it("prefers the title", () => expect(excerpt("<html><head><title>Sign In &amp; more</title></head><body>x</body></html>")).toBe("Sign In & more"));
  it("falls back to visible text without scripts, cut to 200", () => {
    const e = excerpt(`<body><script>var a = 1;</script><p>${"word ".repeat(80)}</p></body>`);
    expect(e.startsWith("word word")).toBe(true);
    expect(e).not.toContain("var a");
    expect(e.length).toBeLessThanOrEqual(200);
  });
  it.each([["two spaces", "my  secret pw"], ["a tab", "my\tsecret pw"], ["a newline", "my\nsecret pw"]])(
    "removes a password with %s even after whitespace is collapsed",
    (_name, pw) => {
      expect(excerpt(`<body><p>pw was ${pw}</p></body>`, [pw])).not.toMatch(/secret/);
      expect(excerpt(`<html><head><title>pw was ${pw}</title></head></html>`, [pw])).not.toMatch(/secret/);
    },
  );
  it("scrubs before cutting, so no secret is half left", () => expect(excerpt(`${"a ".repeat(95)}me@example.org`)).not.toContain("example"));
});

describe("kindOf", () => {
  const h = (o: Record<string, string> = {}) => new Headers(o);
  it.each([
    [429, h(), "", "http-429"],
    [403, h({ "cf-mitigated": "challenge" }), "", "cloudflare"],
    [403, h(), "<title>Attention Required! | Cloudflare</title>", "cloudflare"],
    [200, h(), "<div>Please complete the captcha</div>", "challenge-page"],
    [200, h(), "<title>Account Locked</title>", "account-locked"],
    [403, h(), "Forbidden", "http-403"],
    [404, h(), "", "http-status"],
    [200, h(), '<form><input name="password" type="password"></form>', "login-page-reserved"],
    [200, h(), "<title>Something new</title>", "unknown"],
  ] as [number, Headers, string, string][])("%i %s", (status, headers, body, kind) => expect(kindOf(status, headers, body)).toBe(kind));
});

describe("diagnose", () => {
  it("reports the final host and path without the query", () => {
    const d = diagnose("sso-embed", "https://sso.garmin.com/sso/embed?x=1", res(403, { server: "cloudflare", "cf-ray": "1" }, "https://sso.garmin.com/portal/sso/en-US/sign-in?clientId=x"), "Forbidden", []);
    expect(d).toEqual({ step: "sso-embed", host: "sso.garmin.com", path: "/portal/sso/en-US/sign-in", status: 403, kind: "http-403", server: "cloudflare", cfRay: true, excerpt: "Forbidden" });
  });
  it("uses the request URL when the runtime leaves response.url empty", () => {
    expect(diagnose("profile", "https://connectapi.garmin.com/userprofile-service/socialProfile", res(200, {}, ""), "{}", []).host).toBe("connectapi.garmin.com");
  });
});
