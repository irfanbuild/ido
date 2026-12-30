// The local dashboard: loopback only, the Host header checked, the relay answering only its own origin, and
// the app's web build served with the relay address pointed at itself.
import assert from "node:assert/strict";
import { cp, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { BUILT_HOST, CSP, DEFAULT_PORT, RELAY_CSP, startDashboard, type Dashboard } from "../src/dashboard.ts";
// @ts-expect-error the build script is plain JavaScript
import { BUILT_HOST as BUILD_SCRIPT_HOST } from "../scripts/build.mjs";
import { tempDir } from "./helpers.ts";

// A small fixed copy of what the web build looks like, with the build's address written out (test/fixtures/web).
const FIXTURE = fileURLToPath(new URL("./fixtures/web", import.meta.url));

async function setup() {
  const root = await tempDir();
  const web = join(root, "web");
  await cp(FIXTURE, web, { recursive: true });
  await writeFile(join(root, "secret.txt"), "outside the web folder");
  const seen: { url: string; method: string; headers: Record<string, string> }[] = [];
  const upstream = async (req: Request): Promise<Response> => {
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => { headers[k] = v; });
    seen.push({ url: req.url, method: req.method, headers });
    return new Response("<html>from garmin</html>", { headers: { "content-type": "text/html", "set-cookie": "SESSION=abc; Path=/; HttpOnly" } });
  };
  // The bin passes its web folder with a trailing slash (fileURLToPath of a folder URL).
  const dash = await startDashboard({ port: 0, webDir: `${web}/`, upstream });
  const { after } = await import("node:test");
  after(() => dash.close());
  return { dash, seen };
}

// A raw request, so any Host, path and headers can be sent (fetch fixes the Host and tidies paths).
function raw(dash: Dashboard, o: { path: string; method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: dash.port, path: o.path, method: o.method ?? "GET", headers: o.headers }, (res) => {
      let body = "";
      res.on("data", (c: Buffer) => (body += c.toString()));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end(o.body);
  });
}
const own = (d: Dashboard, extra: Record<string, string> = {}): Record<string, string> => ({ host: `127.0.0.1:${d.port}`, ...extra });

test("the build script and the server agree on the address the web build is made with", async () => {
  assert.equal(BUILD_SCRIPT_HOST, BUILT_HOST);
  assert.equal(BUILT_HOST, `127.0.0.1:${DEFAULT_PORT}`);
  for (const f of ["index.html", join("_expo", "static", "js", "app.js")]) assert.ok((await readFile(join(FIXTURE, f), "utf8")).includes(`http://${BUILT_HOST}/relay`), "the fixtures carry the build's address");
});

test("it listens on the loopback address only", async () => {
  const { dash } = await setup();
  assert.equal(dash.host, "127.0.0.1");
  assert.match(dash.url, /^http:\/\/127\.0\.0\.1:\d+$/);
});

test("a wrong Host is refused, so DNS rebinding from another site gets nothing; localhost is sent to 127.0.0.1", async () => {
  const { dash, seen } = await setup();
  for (const host of ["evil.example", `evil.example:${dash.port}`, "127.0.0.1", `127.0.0.1:${dash.port + 1}`, `localhost.evil.example:${dash.port}`]) {
    const res = await raw(dash, { path: "/", headers: { host } });
    assert.equal(res.status, 421, `host "${host}"`);
  }
  const rebind = await raw(dash, { path: "/relay/sso.garmin.com/sso/embed", headers: { host: `evil.example:${dash.port}`, origin: `http://evil.example:${dash.port}` } });
  assert.equal(rebind.status, 421);
  assert.equal(seen.length, 0);
  const local = await raw(dash, { path: "/some/page?x=1", headers: { host: `localhost:${dash.port}` } });
  assert.equal(local.status, 307);
  assert.equal(local.headers.location, `${dash.url}/some/page?x=1`);
});

test("it serves the app with its own address in place of the build's, a strict policy and no caching surprises", async () => {
  const { dash } = await setup();
  const page = await raw(dash, { path: "/", headers: own(dash) });
  assert.equal(page.status, 200);
  assert.match(String(page.headers["content-type"]), /text\/html/);
  assert.equal(page.headers["content-security-policy"], CSP);
  assert.equal(page.headers["x-content-type-options"], "nosniff");
  assert.ok(page.body.includes(`http://127.0.0.1:${dash.port}/relay`), page.body);
  const js = await raw(dash, { path: "/_expo/static/js/app.js", headers: own(dash) });
  assert.match(String(js.headers["content-type"]), /javascript/);
  assert.ok(js.body.includes(`http://127.0.0.1:${dash.port}/relay`));
  assert.ok(CSP.includes("connect-src 'self'") && !CSP.includes("unsafe-eval") && !/script-src[^;]*unsafe-inline/.test(CSP));
  // A client-side route is the app's page; a missing file is a 404, not the app's page.
  assert.equal((await raw(dash, { path: "/signal/hrv", headers: own(dash) })).body, page.body);
  assert.equal((await raw(dash, { path: "/missing.js", headers: own(dash) })).status, 404);
  assert.equal((await raw(dash, { path: "/sw.js", headers: own(dash) })).status, 404);
  assert.equal((await raw(dash, { path: "/favicon.svg", headers: own(dash) })).headers["content-type"], "image/svg+xml");
  assert.equal((await raw(dash, { path: "/", method: "POST", headers: own(dash) })).status, 405);
});

test("a path cannot leave the web folder", async () => {
  const { dash } = await setup();
  for (const path of ["/%2e%2e/secret.txt", "/..%2fsecret.txt", "/%2e%2e%2fsecret.txt", "/_expo/../../secret.txt", "/%00", "/%zz"]) {
    const res = await raw(dash, { path, headers: own(dash) });
    assert.ok([400, 404].includes(res.status), `${path} gave ${res.status}`);
    assert.ok(!res.body.includes("outside the web folder"), path);
  }
});

test("the relay: its own origin passes through to Garmin; any other origin, or none, is refused before Garmin is called", async () => {
  const { dash, seen } = await setup();
  // A page's own GET: the browser sends no Origin, only Sec-Fetch-Site.
  const same = await raw(dash, { path: "/relay/sso.garmin.com/sso/embed", headers: own(dash, { "sec-fetch-site": "same-origin", "x-ido-h-user-agent": "UA/1", cookie: "browser=cookie" }) });
  assert.equal(same.status, 200);
  assert.equal(same.body, "<html>from garmin</html>");
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.url, "https://sso.garmin.com/sso/embed");
  assert.equal(seen[0]!.headers["user-agent"], "UA/1");
  assert.equal(seen[0]!.headers.cookie, undefined, "the browser's own cookies never go to Garmin");
  assert.equal(JSON.parse(String(same.headers["x-ido-set-cookie"]))[0], "SESSION=abc; Path=/; HttpOnly");
  assert.equal(same.headers["access-control-allow-origin"], dash.url);

  // A POST carries Origin.
  const post = await raw(dash, { path: "/relay/diauth.garmin.com/di-oauth2-service/oauth/token", method: "POST", headers: own(dash, { origin: dash.url, "content-type": "application/x-www-form-urlencoded" }), body: "grant_type=x" });
  assert.equal(post.status, 200);
  assert.equal(seen[1]!.method, "POST");

  const before = seen.length;
  for (const origin of ["https://evil.example", "http://localhost:5173", `http://127.0.0.1:${dash.port + 1}`, "null"]) {
    const res = await raw(dash, { path: "/relay/sso.garmin.com/sso/embed", headers: own(dash, { origin }) });
    assert.equal(res.status, 403, origin);
  }
  // No Origin and not marked same-origin: a script, curl, a form post from another site.
  assert.equal((await raw(dash, { path: "/relay/sso.garmin.com/sso/embed", headers: own(dash) })).status, 403);
  assert.equal((await raw(dash, { path: "/relay/sso.garmin.com/sso/embed", headers: own(dash, { "sec-fetch-site": "cross-site" }) })).status, 403);
  // A preflight from another site.
  const pre = await raw(dash, { path: "/relay/sso.garmin.com/sso/signin", method: "OPTIONS", headers: own(dash, { origin: "https://evil.example", "access-control-request-method": "POST" }) });
  assert.equal(pre.status, 403);
  assert.equal(seen.length, before, "Garmin was not called for any of them");
});

test("the relay passes only the calls iDo makes, to Garmin's hosts only", async () => {
  const { dash, seen } = await setup();
  const h = own(dash, { "sec-fetch-site": "same-origin" });
  assert.equal((await raw(dash, { path: "/relay/evil.example/anything", headers: h })).status, 404);
  assert.equal((await raw(dash, { path: "/relay/sso.garmin.com/admin", headers: h })).status, 404);
  assert.equal((await raw(dash, { path: "/relay/connectapi.garmin.com/usersummary-service/x", method: "DELETE", headers: h })).status, 404);
  assert.equal((await raw(dash, { path: "/relay/", headers: h })).status, 404);
  assert.equal(seen.length, 0);
  assert.equal((await raw(dash, { path: "/relay/connectapi.garmin.com/usersummary-service/usersummary/daily/me?calendarDate=2026-12-27", headers: h })).status, 200);
  assert.equal(seen[0]!.url, "https://connectapi.garmin.com/usersummary-service/usersummary/daily/me?calendarDate=2026-12-27");
});

test("an oversized relay body is refused", async () => {
  const { dash, seen } = await setup();
  const res = await raw(dash, { path: "/relay/sso.garmin.com/sso/signin", method: "POST", headers: own(dash, { origin: dash.url }), body: "x".repeat(1024 * 1024 + 10) });
  assert.equal(res.status, 413);
  assert.equal(seen.length, 0);
});

test("a taken port is an error, not a silent second server", async () => {
  const { dash } = await setup();
  await assert.rejects(() => startDashboard({ port: dash.port, webDir: "/nonexistent" }), (e: NodeJS.ErrnoException) => e.code === "EADDRINUSE");
});

test("a build with no web files says so instead of a blank page", async () => {
  const d = await startDashboard({ port: 0, webDir: join(await tempDir(), "none") });
  const res = await raw(d, { path: "/", headers: own(d) });
  assert.equal(res.status, 503);
  assert.match(res.body, /files are missing from this install/);
  await d.close();
});

test("relay answers cannot run as a page: sandboxed, no sources, no sniffing", async () => {
  const { dash } = await setup();
  const res = await raw(dash, { path: "/relay/sso.garmin.com/sso/embed", headers: own(dash, { "sec-fetch-site": "same-origin" }) });
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-security-policy"], RELAY_CSP);
  assert.equal(RELAY_CSP, "sandbox; default-src 'none'");
  assert.equal(res.headers["x-content-type-options"], "nosniff");
});

// Writes `total` bytes in 64 KB pieces and resolves with the status of the first reply, or "none".
function stream(dash: Dashboard, headers: Record<string, string>, total: number): Promise<number | "none"> {
  return new Promise((resolve) => {
    const req = request({ host: "127.0.0.1", port: dash.port, path: "/relay/sso.garmin.com/sso/signin", method: "POST", headers: { host: `127.0.0.1:${dash.port}`, origin: dash.url, ...headers } }, (res) => { resolve(res.statusCode ?? 0); res.resume(); req.destroy(); });
    req.on("error", () => resolve("none"));
    let sent = 0;
    const piece = Buffer.alloc(64 * 1024, 120);
    const pump = (): void => {
      while (sent < total) {
        sent += piece.length;
        if (!req.write(piece)) { req.once("drain", pump); return; }
      }
      req.end();
    };
    pump();
    setTimeout(() => resolve("none"), 5000).unref();
  });
}

test("an oversized body gets its 413 even while the sender is still sending (chunked, or with a declared length)", async () => {
  const { dash, seen } = await setup();
  assert.equal(await stream(dash, {}, 4 * 1024 * 1024), 413, "no Content-Length: chunked");
  assert.equal(await stream(dash, { "content-length": String(6 * 1024 * 1024) }, 6 * 1024 * 1024), 413, "declared too large up front");
  assert.equal(seen.length, 0);
  // And the server is still fine.
  assert.equal((await raw(dash, { path: "/", headers: own(dash) })).status, 200);
});
