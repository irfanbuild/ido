// `getido-mcp login` against a fake Garmin: the tokens file is private, the password is never written anywhere.
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { PERSONAL_TOKEN_URL } from "../../../src/garmin/auth/personal/index.ts";
import { runLogin, type Terminal } from "../src/login.ts";
import { createSyncer } from "../src/syncer.ts";
import { garminFetch, MFA_CODE, PASSWORD, runtimeIn, tempDir, USERNAME } from "./helpers.ts";

// A terminal that answers prompts from a queue and records everything said and asked.
function terminal(answers: string[]) {
  const said: string[] = [];
  const asked: { prompt: string; hidden: boolean }[] = [];
  const term: Terminal = {
    say: (line) => void said.push(line),
    ask: async (prompt, o = {}) => { asked.push({ prompt, hidden: o.hidden === true }); return answers.shift() ?? ""; },
  };
  return { term, said, asked, everything: () => [...said, ...asked.map((a) => a.prompt)].join("\n") };
}

// Every byte under the folder, as text.
async function allFiles(dir: string): Promise<string> {
  let out = "";
  for (const name of await readdir(dir, { recursive: true })) {
    const path = join(dir, name);
    if ((await stat(path)).isFile()) out += `${name}\n${await readFile(path, "utf8")}\n`;
  }
  return out;
}

test("sign in with a password: tokens saved mode 0600, the password in no file and no output, then the first sync", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const rt = await runtimeIn(dir, { fetch: g.fetch });
  const t = terminal([USERNAME, PASSWORD]);
  const code = await runLogin(rt, t.term, createSyncer(rt, { clock: g.clock }), { key: false, sync: true });
  assert.equal(code, 0, t.said.join("\n"));

  // The password prompt is hidden, the username prompt is not.
  assert.deepEqual(t.asked.map((a) => a.hidden), [false, true]);
  assert.match(t.said.join("\n"), /Signed in as Test User\./);
  assert.match(t.said.join("\n"), /Done: 90 days up to 2026-12-27\./);
  assert.match(t.said.join("\n"), /claude mcp add ido -- npx -y getido-mcp/);

  const tokensPath = join(dir, "tokens.json");
  assert.equal((await stat(tokensPath)).mode & 0o777, 0o600);
  assert.equal((await stat(dir)).mode & 0o777, 0o700);
  assert.equal((await stat(join(dir, "cache.json"))).mode & 0o777, 0o600);
  const saved = JSON.parse(await readFile(tokensPath, "utf8")) as { garmin: Record<string, unknown>; method: string };
  assert.deepEqual(Object.keys(saved.garmin).sort(), ["accessToken", "clientId", "displayName", "expiresAt", "refreshToken"]);
  assert.equal(saved.method, "garmin");

  assert.ok(!(await allFiles(dir)).includes(PASSWORD), "the password is in no file");
  assert.ok(!t.everything().includes(PASSWORD), "the password is in no output");
  // Only Garmin's three sign-in hosts were called with it.
  assert.deepEqual([...g.hosts].sort(), ["connectapi.garmin.com", "diauth.garmin.com", "sso.garmin.com"]);
});

test("the honest copy says what is saved and where, and that the route is unofficial", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const rt = await runtimeIn(dir, { fetch: g.fetch });
  const t = terminal([USERNAME, PASSWORD]);
  await runLogin(rt, t.term, createSyncer(rt, { clock: g.clock }), { key: false, sync: false });
  const said = t.said.join("\n");
  assert.match(said, /does not save it, log it or send it anywhere else/);
  assert.ok(said.includes(join(dir, "tokens.json")));
  assert.match(said, /readable only by you/);
  assert.match(said, /unofficial route/);
  assert.match(said, /login --key/);
});

test("an MFA code is asked for, and asked in the clear (it is single use)", async () => {
  const dir = await tempDir();
  const g = garminFetch({ mfa: "totp" });
  const rt = await runtimeIn(dir, { fetch: g.fetch });
  const t = terminal([USERNAME, PASSWORD, MFA_CODE]);
  assert.equal(await runLogin(rt, t.term, createSyncer(rt, { clock: g.clock }), { key: false, sync: false }), 0, t.said.join("\n"));
  assert.ok(t.asked.some((a) => a.prompt.includes("verification code")));
  assert.ok(!(await allFiles(dir)).includes(MFA_CODE), "the code is not kept");
});

test("a wrong password: a plain message, exit 1, nothing saved, the password nowhere", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const rt = await runtimeIn(dir, { fetch: g.fetch });
  const t = terminal([USERNAME, "wrong-SENTINEL-9902"]);
  const code = await runLogin(rt, t.term, createSyncer(rt, { clock: g.clock }), { key: false, sync: true });
  assert.equal(code, 1);
  assert.match(t.said.join("\n"), /Garmin did not accept that username or password\. Check them and try again\./);
  assert.deepEqual(await readdir(dir), []);
  assert.ok(!t.everything().includes("wrong-SENTINEL-9902"));
});

test("empty answers are asked again and never sent to Garmin", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const rt = await runtimeIn(dir, { fetch: g.fetch });
  const t = terminal(["", "", "", ""]);
  assert.equal(await runLogin(rt, t.term, createSyncer(rt, { clock: g.clock }), { key: false, sync: true }), 2);
  assert.match(t.said.join("\n"), /Nothing was sent to Garmin\./);
  assert.equal(g.hosts.size, 0);
});

test("a Garmin refusal prints the scrubbed diagnostic and points at the key", async () => {
  const dir = await tempDir();
  const refusing = async (url: string): Promise<Response> => {
    const res = new Response("<html><head><title>Just a moment...</title></head><body>cf-chl</body></html>", { status: 403, headers: { server: "cloudflare", "cf-ray": "x-KUL" } });
    Object.defineProperty(res, "url", { value: url });
    return res;
  };
  const rt = await runtimeIn(dir, { fetch: refusing });
  const t = terminal([USERNAME, PASSWORD]);
  assert.equal(await runLogin(rt, t.term, createSyncer(rt), { key: false, sync: true }), 1);
  const said = t.said.join("\n");
  assert.match(said, /Garmin is not available through this app right now/);
  assert.match(said, /Diagnostic \(safe to paste into an issue\)/);
  assert.match(said, /cloudflare/);
  assert.match(said, /getido-mcp login --key/);
  assert.ok(!said.includes(PASSWORD) && !said.includes(USERNAME));
});

test("--key: the key is read hidden and saved with the way in; no password is involved", async () => {
  const dir = await tempDir();
  const KEY = "made-up-personal-key-0123456789abcdef";
  const calls: string[] = [];
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push(`${init?.method ?? "GET"} ${new URL(url).host}`);
    if (url === PERSONAL_TOKEN_URL) {
      const b64 = (s: string): string => btoa(s).replace(/=+$/, "");
      return new Response(`${b64('{"alg":"none"}')}.${b64(JSON.stringify({ exp: Date.parse("2026-12-28T00:00:00Z") / 1000 }))}.sig`);
    }
    return new Response(JSON.stringify({ displayName: "key-user" }));
  };
  const rt = await runtimeIn(dir, { fetch });
  const t = terminal([`  ${KEY}  `]);
  assert.equal(await runLogin(rt, t.term, createSyncer(rt), { key: true, sync: false }), 0, t.said.join("\n"));
  assert.deepEqual(t.asked.map((a) => a.hidden), [true]);
  assert.match(t.said.join("\n"), /Signed in as key-user\./);
  assert.match(t.said.join("\n"), /no Training Readiness and no strength sets/);
  assert.equal((await stat(join(dir, "tokens.json"))).mode & 0o777, 0o600);
  const saved = JSON.parse(await readFile(join(dir, "tokens.json"), "utf8")) as { method: string; personal: { apiKey: string } };
  assert.equal(saved.method, "personalKey");
  assert.equal(saved.personal.apiKey, KEY);
  assert.ok(!t.everything().includes(KEY), "the key is never printed");
  assert.deepEqual([...new Set(calls.map((c) => c.split(" ")[1]))], ["personal.connectapi.garmin.com"]);
});

test("logout deletes the tokens and the data", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const rt = await runtimeIn(dir, { fetch: g.fetch });
  const t = terminal([USERNAME, PASSWORD]);
  await runLogin(rt, t.term, createSyncer(rt, { clock: g.clock }), { key: false, sync: true });
  assert.deepEqual((await readdir(dir)).sort(), ["cache.json", "tokens.json"]);
  await rt.logout();
  assert.deepEqual(await readdir(dir), []);
  assert.equal(await rt.auth.peek(), null);
});
