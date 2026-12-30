// The copy rules (docs/today.md and the project's): no em dashes anywhere a person reads, and the version
// the server reports is the package's.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { HELP } from "../src/args.ts";
import { INSTRUCTIONS, TOOLS } from "../src/server.ts";
import { INTRO_KEY, INTRO_PASSWORD } from "../src/login.ts";
import { VERSION } from "../src/version.ts";
import { load, progressText, signalText, SIGNAL_NAMES, PERIOD_NAMES, statusText, todayText } from "../src/views.ts";
import { NOW, runtimeIn, tempDir, writeDemoCache } from "./helpers.ts";

const pkgDir = fileURLToPath(new URL("..", import.meta.url));
const EM_DASH = "\u2014";

test("the version in the bundle is the package's", async () => {
  const pkg = JSON.parse(await readFile(join(pkgDir, "package.json"), "utf8")) as { version: string; name: string; license: string; engines: { node: string }; bin: Record<string, string> };
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.name, "getido-mcp");
  assert.equal(pkg.license, "MIT");
  assert.equal(pkg.engines.node, ">=20");
  assert.equal(pkg.bin["getido-mcp"], "dist/cli.mjs");
});

test("the package declares no runtime dependencies: everything is bundled", async () => {
  const pkg = JSON.parse(await readFile(join(pkgDir, "package.json"), "utf8")) as Record<string, unknown>;
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.peerDependencies, undefined);
  assert.deepEqual(Object.keys(pkg.devDependencies as object).sort(), ["@modelcontextprotocol/sdk", "@types/node", "esbuild", "typescript"]);
  for (const v of Object.values(pkg.devDependencies as Record<string, string>)) assert.match(v, /^\d+\.\d+\.\d+$/, "pinned exactly");
});

test("no em dash in what the tools say, the help, the login copy, the README or the source", async () => {
  const dir = await tempDir();
  for (const day of ["Recovery low", "Mostly steady", "All clear"]) {
    await writeDemoCache(join(dir, "cache.json"), day);
    const rt = await runtimeIn(dir);
    const data = await load(rt.cache);
    const texts = [todayText(data, NOW), progressText(data, NOW, "month"), progressText(data, NOW, "quarter")];
    for (const s of SIGNAL_NAMES) for (const p of PERIOD_NAMES) texts.push(signalText(data, NOW, s, p));
    for (const t of texts) { assert.ok(!t.includes(EM_DASH), t.slice(0, 80)); assert.doesNotMatch(t, /undefined|NaN|\[object/); assert.ok(!t.includes("\u00a0"), "no stray no-break spaces"); }
  }
  const status = statusText({ signedIn: null, days: 0, first: null, last: null, strengthSessions: 0, lastSyncAt: null, lastSyncedDate: null, sync: { running: false, done: 90, total: 90, lastError: null }, configDir: "/x" }, NOW);
  const prose = [HELP, INSTRUCTIONS, status, ...INTRO_KEY, ...INTRO_PASSWORD, ...TOOLS.map((t) => t.description)];
  for (const p of prose) assert.ok(!p.includes(EM_DASH), p.slice(0, 60));
  for (const file of [join(pkgDir, "README.md"), ...(await readdir(join(pkgDir, "src"))).map((f) => join(pkgDir, "src", f))]) {
    assert.ok(!(await readFile(file, "utf8").catch(() => "")).includes(EM_DASH), file);
  }
});

test("client config pins the major version, in the help, the login output, this README and the root README", async () => {
  const unpinned = /(claude|codex) mcp add ido -- npx -y getido-mcp(?!@0)/;
  const root = join(pkgDir, "..", "..", "README.md");
  for (const [name, text] of [["help", HELP], ["package README", await readFile(join(pkgDir, "README.md"), "utf8")], ["root README", await readFile(root, "utf8")], ["login source", await readFile(join(pkgDir, "src", "login.ts"), "utf8")]] as const) {
    assert.doesNotMatch(text, unpinned, name);
    assert.match(text, /claude mcp add ido -- npx -y getido-mcp@0/, name);
    assert.match(text, /codex mcp add ido -- npx -y getido-mcp@0/, name);
  }
});

test("the help does not promise mode 0600 on Windows, and the README has the shared-machine and publishing notes", async () => {
  assert.doesNotMatch(HELP, /0600|readable only by you\)/);
  assert.match(HELP, /Windows they follow your user profile/);
  const readme = await readFile(join(pkgDir, "README.md"), "utf8");
  assert.match(readme, /\*\*Shared machines\.\*\*[^\n]*another local user could start something on `127\.0\.0\.1:47821`/);
  assert.match(readme, /private `--port`/);
  assert.match(readme, /## Publishing/);
  assert.match(readme, /npm publish --provenance/);
  assert.match(readme, /two-factor/);
});
