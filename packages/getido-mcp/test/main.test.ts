// The commands through `run`, with a fake terminal and runtime.
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { test } from "node:test";
import { HELP } from "../src/args.ts";
import { run, type Io } from "../src/main.ts";
import { VERSION } from "../src/version.ts";
import { garminFetch, PASSWORD, runtimeIn, tempDir, USERNAME, writeDemoCache } from "./helpers.ts";

function io(dir: string, o: { tty?: boolean; input?: string; fetch?: Parameters<typeof runtimeIn>[1] } = {}) {
  const out: string[] = [], err: string[] = [];
  const sink = (into: string[]): Writable => new Writable({ write(chunk, _enc, done) { into.push(String(chunk)); done(); } });
  const stdin = new PassThrough();
  (stdin as unknown as { isTTY: boolean }).isTTY = o.tty === true;
  if (o.input !== undefined) stdin.end(o.input);
  const opened: string[] = [];
  let stop: () => void = () => undefined;
  const stopped = new Promise<void>((resolve) => { stop = resolve; });
  const deps: Io = {
    stdin: stdin as never, stdout: sink(out), stderr: sink(err), runtime: () => runtimeIn(dir, o.fetch ?? {}),
    webDir: join(dir, "web"), openBrowser: (url) => void opened.push(url), stopped,
  };
  return { deps, out: () => out.join(""), err: () => err.join(""), opened, stop };
}

test("--version, --help and a bad command", async () => {
  const dir = await tempDir();
  const a = io(dir);
  assert.equal(await run(["--version"], a.deps), 0);
  assert.equal(a.out(), `${VERSION}\n`);
  const b = io(dir);
  assert.equal(await run(["--help"], b.deps), 0);
  assert.equal(b.out(), `${HELP}\n`);
  const c = io(dir);
  assert.equal(await run(["nope"], c.deps), 2);
  assert.match(c.err(), /Unknown command "nope"/);
});

test("started by hand in a terminal, the server explains itself instead of waiting forever", async () => {
  const x = io(await tempDir(), { tty: true });
  assert.equal(await run([], x.deps), 2);
  assert.match(x.err(), /This is an MCP server: your assistant starts it/);
  assert.match(x.err(), /claude mcp add ido -- npx -y getido-mcp/);
});

test("status and logout", async () => {
  const dir = await tempDir();
  await writeDemoCache(join(dir, "cache.json"));
  const s = io(dir);
  assert.equal(await run(["status"], s.deps), 0);
  assert.match(s.out(), /Not signed in/);
  assert.match(s.out(), /Days held: 90/);
  assert.ok(s.out().includes(`Files are in ${dir}`), "the terminal command says where the files are");
  const l = io(dir);
  assert.equal(await run(["logout"], l.deps), 0);
  assert.match(l.out(), /Signed out\. The saved sign-in and the saved data in .* are deleted\./);
  assert.match(l.out(), /Garmin's own session is not ended by this/);
  assert.deepEqual(await readdir(dir), []);
});

test("login then sync, from the command line", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const x = io(dir, { input: `${USERNAME}\n${PASSWORD}\n`, fetch: { fetch: g.fetch } });
  // The terminal here is a pipe, so the prompts read lines; the first sync uses the real pacing unless skipped.
  assert.equal(await run(["login", "--no-sync"], x.deps), 0, x.out() + x.err());
  assert.match(x.out(), /Signed in as Test User\./);
  assert.ok(!x.out().includes(PASSWORD));
  const nothing = io(await tempDir());
  assert.equal(await run(["sync"], nothing.deps), 1);
  assert.match(nothing.err(), /Not signed in\. Run `getido-mcp login` first\./);
});

test("dashboard: starts, prints its address, opens the browser, stops on request", async () => {
  const dir = await tempDir();
  const x = io(dir);
  const done = run(["dashboard", "--port", "0"], x.deps).catch((e: unknown) => e);
  // --port 0 is refused by the parser (1 to 65535): the error is the answer.
  assert.equal(await done, 2);
  assert.match(x.err(), /--port needs a number/);

  const y = io(dir);
  const running = run(["dashboard"], y.deps);
  await new Promise((r) => setTimeout(r, 200));
  if (!y.out().includes("iDo dashboard:")) { y.stop(); await running; assert.fail(`did not start: ${y.err()}`); }
  assert.match(y.out(), /iDo dashboard: http:\/\/127\.0\.0\.1:47821\/\?browser/);
  assert.match(y.out(), /keeps its own sign-in and data in your browser/);
  assert.deepEqual(y.opened, ["http://127.0.0.1:47821/?browser"]);
  const busy = io(dir);
  assert.equal(await run(["dashboard", "--no-open"], busy.deps), 1);
  assert.match(busy.err(), /Port 47821 is in use\. Pick another with --port\./);
  y.stop();
  assert.equal(await running, 0);
});
