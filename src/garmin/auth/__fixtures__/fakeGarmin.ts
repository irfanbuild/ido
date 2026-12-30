import { MFA_CODE, PASSWORD, TICKET, challengePage, lockedPage, mfaPage, signinPage, successPage } from "./pages.ts";

export interface FakeOptions {
  cookies: "native" | "manual"; // native: Set-Cookie is hidden and the double keeps cookies, like React Native
  mfa?: "totp" | "email" | "email-same-title";
  signin429?: boolean;
  mfa429?: boolean;
  challenge?: "403" | "200"; // a Cloudflare page in place of the credential answer
  signinPageChallenge?: boolean; // a Cloudflare page in place of the sign-in form
  submitStatus?: number; // a bare status on the credential POST
  locked?: boolean;
  wrongTitle?: string; // the credential POST answers with this title
  redirectSsoTo?: string; // final response.url of the SSO embed call
  diRefusedFor?: string[]; // DI client ids the exchange refuses with 401
  refreshStatus?: () => number;
}

export function fakeGarmin(o: FakeOptions) {
  const calls: string[] = [];
  const requests: { url: string; init: RequestInit }[] = [];
  let session = false;
  let tokenCount = 0;
  let mfaCodeRequested = false;
  const reply = (body: string, url: string, status = 200, headers: Record<string, string> = {}) => {
    const res = new Response(body, { status, headers });
    Object.defineProperty(res, "url", { value: url });
    return res;
  };
  const withSession = (res: Response) => {
    if (o.cookies === "manual") res.headers.append("set-cookie", "SESSION=fake-session; Path=/; HttpOnly");
    return res;
  };
  const cookieOk = (init: RequestInit) =>
    session && (o.cookies === "native" ? init.credentials === "include" : new Headers(init.headers).get("cookie")?.includes("SESSION=fake-session") === true);
  const bodyOf = (init: RequestInit) => new URLSearchParams(String(init.body ?? ""));
  const cf = { "cf-ray": "8f00fixture-KUL", server: "cloudflare" };
  const issue = () => {
    tokenCount += 1;
    return JSON.stringify({ access_token: `AT-${tokenCount}`, refresh_token: `RT-${tokenCount}`, expires_in: 3600 });
  };

  const fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url);
    calls.push(`${init.method ?? "GET"} ${u.host}${u.pathname}`);
    requests.push({ url, init });
    const h = new Headers(init.headers);
    const auth = h.get("authorization") ?? "";
    switch (u.pathname) {
      case "/sso/embed":
        session = true;
        return withSession(reply("<html></html>", o.redirectSsoTo ?? url));
      case "/sso/signin": {
        if (init.method !== "POST") return o.signinPageChallenge ? reply(challengePage(), url, 403, cf) : reply(signinPage(), url);
        if (o.signin429) return reply("slow down", url, 429, { "retry-after": "30" });
        if (o.challenge) return reply(challengePage(), url, o.challenge === "403" ? 403 : 200, cf);
        if (o.submitStatus) return reply("refused", url, o.submitStatus);
        if (o.locked) return reply(lockedPage(), url);
        if (o.wrongTitle) return reply(signinPage("", o.wrongTitle), url);
        const b = bodyOf(init);
        if (!cookieOk(init) || b.get("_csrf") !== "CSRF-FIXTURE-1" || b.get("embed") !== "true") return reply(signinPage("session lost"), url);
        if (b.get("password") !== PASSWORD) return reply(signinPage("credentials rejected"), url);
        if (o.mfa) return reply(mfaPage(o.mfa === "totp" ? "totp" : "email", o.mfa === "email-same-title"), url);
        return reply(successPage(), url);
      }
      case "/sso/verifyMFA/mfaCode":
        mfaCodeRequested = cookieOk(init) && u.searchParams.get("clientId") === "CLIENT-FIXTURE" && JSON.parse(String(init.body)).customerGuid === "GUID-FIXTURE-9f8e7d";
        return reply("{}", url);
      case "/sso/verifyMFA/loginEnterMfaCode": {
        if (o.mfa429) return reply("slow down", url, 429);
        const b = bodyOf(init);
        if (!cookieOk(init) || b.get("_csrf") !== "CSRF-FIXTURE-2") return reply(signinPage("session lost"), url);
        if (o.mfa !== "totp" && !mfaCodeRequested) return reply(mfaPage("email"), url);
        return reply(b.get("mfa-code") === MFA_CODE ? successPage() : mfaPage(), url);
      }
      case "/di-oauth2-service/oauth/token": {
        const b = bodyOf(init);
        const clientId = b.get("client_id") ?? "";
        if (auth !== `Basic ${btoa(`${clientId}:`)}`) return reply("bad client", url, 401);
        if (b.get("grant_type") === "refresh_token") {
          const status = o.refreshStatus?.() ?? 200;
          if (status !== 200) return reply("no", url, status);
          return b.get("refresh_token") === `RT-${tokenCount}` ? reply(issue(), url) : reply("no", url, 401);
        }
        if (o.diRefusedFor?.includes(clientId)) return reply(`{"error":"unauthorized_client","service_ticket":"${b.get("service_ticket")}"}`, url, 401);
        if (b.get("service_ticket") !== TICKET || b.get("service_url") !== "https://sso.garmin.com/sso/embed") return reply("no", url, 400);
        return reply(issue(), url);
      }
      case "/userprofile-service/socialProfile":
        return auth === `Bearer AT-${tokenCount}` ? reply(JSON.stringify({ displayName: "Test User" }), url) : reply("no", url, 401);
      default:
        if (u.pathname.startsWith("/usersummary-service/usersummary/daily/")) {
          return auth === `Bearer AT-${tokenCount}` ? reply(JSON.stringify({ totalSteps: 4321 }), url) : reply("expired", url, 401);
        }
        return reply("not found", url, 404);
    }
  };
  return { fetch, calls, requests, accessTokensIssued: () => tokenCount, mfaCodeRequested: () => mfaCodeRequested };
}
