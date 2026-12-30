import { ALLOWED_HOSTS, guardedFetch } from "../hosts.ts";
import { HostNotAllowed, Network } from "../errors.ts";

const ok = (url: string) => {
  const res = new Response("secret-body");
  Object.defineProperty(res, "url", { value: url });
  return res;
};

describe("guardedFetch", () => {
  it("names exactly three hosts", () => {
    expect(ALLOWED_HOSTS).toEqual(["sso.garmin.com", "connectapi.garmin.com", "diauth.garmin.com"]);
  });
  it.each([
    "https://example.com/",
    "http://sso.garmin.com/sso",
    "https://sso.garmin.com.evil.example/",
    "https://evil.example/@sso.garmin.com",
    "https://sso.garmin.com:8443/x",
    "https://sso.garmin.com@evil.example/",
    "ftp://sso.garmin.com/",
  ])("blocks %s before the call", async (url) => {
    const inner = jest.fn();
    await expect(guardedFetch(inner)(url)).rejects.toBeInstanceOf(HostNotAllowed);
    expect(inner).not.toHaveBeenCalled();
  });
  it.each(["https://sso.garmin.com/sso", "https://connectapi.garmin.com/a?b=c", "https://diauth.garmin.com/di-oauth2-service/oauth/token"])("allows %s", async (url) => {
    expect((await guardedFetch(async (u) => ok(u))(url)).status).toBe(200);
  });
  it("throws when the final URL after a redirect is another host, and returns nothing", async () => {
    const got = await guardedFetch(async () => ok("https://evil.example/x"))("https://sso.garmin.com/sso").catch((e: unknown) => e);
    expect(got).toBeInstanceOf(HostNotAllowed);
  });
  it("turns a fetch failure into Network without the URL", async () => {
    const err = await guardedFetch(async () => { throw new TypeError("failed https://sso.garmin.com/sso?pw=x"); })("https://sso.garmin.com/sso").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Network);
    expect((err as Error).message).not.toContain("pw=x");
  });
});
