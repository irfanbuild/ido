// Several processes on one config folder: logout stays done, a newer cache is never overwritten, a rotating
// refresh token is spent once, one sync runs at a time, and the folder and its files stay private.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, readdir, readFile, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { demoDailySummary } from "../../../src/demo/data.ts";
import { SYNC_KEYS } from "../../../src/cache/types.ts";
import { FileCache } from "../src/fileCache.ts";
import { ensurePrivateDir, writePrivate } from "../src/files.ts";
import { hooks, held, lockWithWait, takeOver, tryLock } from "../src/lock.ts";
import { REFRESH_LOCK_STALE_MS, refreshTokenOf, sharedRefresh } from "../src/sharedRefresh.ts";
import { getEventListeners } from "node:events";
import { createFileState } from "../src/state.ts";
import { BUSY_MESSAGE, createSyncer } from "../src/syncer.ts";
import { garminFetch, NOW, PASSWORD, runtimeIn, tempDir, USERNAME } from "./helpers.ts";

async function deadPid(): Promise<number> {
  return Number(spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout);
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const posix = process.platform !== "win32";

async function signedInAndSynced(dir: string, g = garminFetch()) {
  const a = await runtimeIn(dir, { fetch: g.fetch });
  await a.auth.login({ username: USERNAME, password: PASSWORD });
  assert.equal((await createSyncer(a, { clock: g.clock }).start()).ok, true);
  return { a, g };
}

// ---------------------------------------------------------------- 1. logout stays done, a newer file is kept

test("logout in a terminal is not undone by a running server, whatever it saves or does on exit", async () => {
  const dir = await tempDir();
  const { a: server } = await signedInAndSynced(dir);
  const terminal = await runtimeIn(dir);
  await terminal.logout();
  assert.deepEqual(await readdir(dir), []);

  // The server had writes of its own not yet saved, and its exit saves.
  await server.cache.upsertDailySummary(demoDailySummary("2026-12-28", 1));
  await server.cache.flush();
  await server.cache.flush();
  await wait(20); // and a debounced save timer firing
  assert.deepEqual(await readdir(dir), [], "no cache.json, no tokens.json came back");
  assert.equal((await server.cache.counts()).days, 0, "it holds nothing after being logged out");
});

test("a server with nothing to save does not touch the file on exit, and follows a logout on its next read", async () => {
  const dir = await tempDir();
  const { a: server } = await signedInAndSynced(dir);
  const terminal = await runtimeIn(dir);
  await terminal.logout();
  await server.cache.flush(); // the process-exit save
  assert.deepEqual(await readdir(dir), []);
  await server.cache.refresh();
  assert.equal((await server.cache.counts()).days, 0);
});

test("the sign-in being gone is enough, even if the cache file is still there", async () => {
  const dir = await tempDir();
  const { a: server } = await signedInAndSynced(dir);
  await server.state.wipe(); // tokens.json removed by something else
  await server.cache.upsertDailySummary(demoDailySummary("2026-12-28", 1));
  const before = await readFile(join(dir, "cache.json"), "utf8");
  await server.cache.flush();
  assert.equal(await readFile(join(dir, "cache.json"), "utf8"), before, "nothing was written");
});

test("a cache another process saved is merged with, never overwritten by a stale one", async () => {
  const dir = await tempDir();
  const path = join(dir, "cache.json");
  const first = await FileCache.open(path, 0);
  await first.upsertDailySummary(demoDailySummary("2026-12-01", 1));
  await first.setSyncState(SYNC_KEYS.lastSyncedDate, "2026-12-01");
  await first.flush();

  const stale = await FileCache.open(path, 60_000); // a server that read the file a while ago
  const terminal = await FileCache.open(path, 0);
  await wait(10);
  await terminal.upsertDailySummary(demoDailySummary("2026-12-02", 2));
  await terminal.upsertDailySummary(demoDailySummary("2026-12-03", 3));
  await terminal.setSyncState(SYNC_KEYS.lastSyncedDate, "2026-12-03");
  await terminal.flush();
  const theirs = await readFile(path, "utf8");

  // Not dirty: saving does nothing, so their file stands.
  await stale.flush();
  assert.equal(await readFile(path, "utf8"), theirs);

  // Dirty: its own write goes on top of theirs, and the sync mark does not go backwards.
  await stale.upsertDailySummary(demoDailySummary("2026-12-04", 4));
  await stale.setSyncState(SYNC_KEYS.lastSyncedDate, "2026-12-02");
  await stale.flush();
  const merged = await FileCache.open(path, 0);
  assert.deepEqual((await merged.getDailySummaries({ from: "2026-12-01", to: "2026-12-31" })).map((d) => d.date), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  assert.equal(await merged.getSyncState(SYNC_KEYS.lastSyncedDate), "2026-12-03");
  assert.equal((await stale.counts()).days, 4, "and the saving process now holds the merge too");
});

// ---------------------------------------------------------------- 2. refresh tokens that rotate

test("two processes refreshing at once spend the refresh token once and both stay signed in", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  // Every refresh the fake Garmin is asked for, by the refresh token it is asked to spend.
  const spent = new Map<string, number>();
  const counting = async (url: string, init?: RequestInit): Promise<Response> => {
    const token = refreshTokenOf(url, init);
    if (token !== null) spent.set(token, (spent.get(token) ?? 0) + 1);
    return g.fetch(url, init);
  };
  let t = NOW;
  const a = await runtimeIn(dir, { fetch: counting, now: () => t });
  await a.auth.login({ username: USERNAME, password: PASSWORD });
  const b = await runtimeIn(dir, { fetch: counting, now: () => t });
  const issued = g.signIn.accessTokensIssued();
  t += 2 * 3_600_000; // the access token has expired for both
  const path = "/usersummary-service/usersummary/daily/me?calendarDate=2026-12-27";
  const [ra, rb] = await Promise.all([a.auth.authedFetch(path), b.auth.authedFetch(path)]);
  assert.equal(ra.status, 200);
  assert.equal(rb.status, 200);
  assert.equal(g.signIn.accessTokensIssued(), issued + 1, "one refresh, not two");
  assert.deepEqual([...spent.values()], [1], "Garmin was asked to spend one refresh token, once");
  assert.ok(await a.state.garminTokens.get(), "still signed in");
  assert.equal((await b.state.garminTokens.get())?.refreshToken, (await a.state.garminTokens.get())?.refreshToken);
});

test("a refresh refused because another process spent the token first is answered from tokens.json, once, before anything is cleared", async () => {
  const dir = await tempDir();
  const state = createFileState(join(dir, "tokens.json"));
  const one = { accessToken: "AT-1", refreshToken: "RT-1", expiresAt: NOW - 1000, clientId: "c", displayName: "d" };
  const two = { ...one, accessToken: "AT-2", refreshToken: "RT-2", expiresAt: NOW + 3_600_000 };
  await state.garminTokens.set(one);
  let sent = 0;
  const inner = async (): Promise<Response> => {
    sent++;
    await createFileState(join(dir, "tokens.json")).garminTokens.set(two); // the other process finishes first
    return new Response("no", { status: 401 });
  };
  const fetchFn = sharedRefresh(inner, { lockPath: join(dir, "refresh.lock"), tokens: state.garminTokens, replace: state.replaceGarmin, now: () => NOW });
  const res = await fetchFn("https://diauth.garmin.com/di-oauth2-service/oauth/token", { method: "POST", body: "grant_type=refresh_token&client_id=c&refresh_token=RT-1" });
  assert.equal(sent, 1);
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { refresh_token: string }).refresh_token, "RT-2");
  assert.equal((await state.garminTokens.get())?.refreshToken, "RT-2");
  assert.deepEqual(await readdir(dir), ["tokens.json"], "the lock is gone");

  // A genuine refusal (nothing changed) is passed on as it is.
  const refused = sharedRefresh(async () => new Response("no", { status: 401 }), { lockPath: join(dir, "refresh.lock"), tokens: state.garminTokens, replace: state.replaceGarmin, now: () => NOW });
  assert.equal((await refused("https://diauth.garmin.com/di-oauth2-service/oauth/token", { method: "POST", body: "grant_type=refresh_token&refresh_token=RT-2" })).status, 401);
  // Other calls pass straight through.
  let passed = 0;
  await sharedRefresh(async () => { passed++; return new Response("ok"); }, { lockPath: join(dir, "refresh.lock"), tokens: state.garminTokens, replace: state.replaceGarmin, now: () => NOW })("https://connectapi.garmin.com/x", {});
  assert.equal(passed, 1);
});

test("the store does not clear tokens another process has refreshed, but logout always wipes", async () => {
  const dir = await tempDir();
  const path = join(dir, "tokens.json");
  const mine = createFileState(path);
  const one = { accessToken: "AT-1", refreshToken: "RT-1", expiresAt: 1, clientId: "c", displayName: "d" };
  await mine.garminTokens.set(one);
  await mine.garminTokens.get();
  await createFileState(path).garminTokens.set({ ...one, refreshToken: "RT-2" });
  await mine.garminTokens.clear(); // what a refused refresh does
  assert.equal((await mine.garminTokens.get())?.refreshToken, "RT-2");
  await mine.wipe();
  assert.equal(await mine.garminTokens.get(), null);
});

// ---------------------------------------------------------------- 3. a private folder

test("an existing folder is made 0700, and a folder that is not ours and others can write is refused", { skip: !posix }, async () => {
  const dir = join(await tempDir(), "getido");
  await mkdir(dir, { mode: 0o755 });
  await chmod(dir, 0o755);
  await writePrivate(join(dir, "tokens.json"), "{}");
  assert.equal((await stat(dir)).mode & 0o777, 0o700);
  assert.equal((await stat(join(dir, "tokens.json"))).mode & 0o777, 0o600);
  // /tmp belongs to root and anyone can write to it.
  await assert.rejects(() => ensurePrivateDir("/tmp"), /belongs to another user and others can write to it/);
});

test("the temp file is made with O_EXCL: a planted symlink is never followed", { skip: !posix }, async () => {
  const dir = await tempDir();
  const victim = join(dir, "victim.txt");
  await writeFile(victim, "keep me");
  const temp = join(dir, "tokens.json.tmp-planted");
  await symlink(victim, temp);
  await assert.rejects(() => writePrivate(join(dir, "tokens.json"), "SECRET", temp), (e: NodeJS.ErrnoException) => e.code === "EEXIST");
  assert.equal(await readFile(victim, "utf8"), "keep me");
  assert.equal((await readdir(dir)).includes("tokens.json"), false);
});

// ---------------------------------------------------------------- 4. one sync at a time

test("a second process does not start a second first sync; it says so and has the days afterwards", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let open = false;
  const gated = async (url: string, init?: RequestInit): Promise<Response> => {
    if (open && new URL(url).host === "connectapi.garmin.com" && !url.includes("socialProfile")) await gate;
    return g.fetch(url, init);
  };
  const a = await runtimeIn(dir, { fetch: gated });
  await a.auth.login({ username: USERNAME, password: PASSWORD });
  const b = await runtimeIn(dir, { fetch: g.fetch });
  open = true;
  const first = createSyncer(a, { clock: g.clock });
  const running = first.start();
  await wait(30);

  const second = createSyncer(b, { clock: g.clock });
  const outcome = await second.start();
  assert.equal(outcome.ok, false);
  assert.ok(!outcome.ok && outcome.busy === true);
  assert.equal(!outcome.ok && outcome.message, BUSY_MESSAGE);
  assert.equal((await second.progress()).running, true, "and status says one is running");

  release();
  assert.equal((await running).ok, true);
  assert.equal(await held(a.syncLockPath, 120_000), false, "the lock is released");
  await b.cache.refresh();
  assert.equal((await b.cache.counts()).days, 90);
  assert.equal((await second.start()).ok, true, "and the next sync from the second process goes ahead");
});

test("a lock left by a process that died, or not touched for too long, is taken over; a live one is respected", async () => {
  const dir = await tempDir();
  const path = join(dir, "sync.lock");
  const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" });
  await writeFile(path, JSON.stringify({ pid: Number(dead.stdout), nonce: "gone" }));
  const taken = await tryLock(path, { staleMs: 60_000 });
  assert.ok(taken, "dead owner");
  assert.equal(await tryLock(path, { staleMs: 60_000 }), null, "now held by this live process");
  const old = new Date(Date.now() - 10 * 60_000);
  await utimes(path, old, old);
  const again = await tryLock(path, { staleMs: 60_000 });
  assert.ok(again, "not touched for too long");
  await again.release();
  assert.deepEqual(await readdir(dir), []);
});

test("a long sync keeps its lock fresh", async () => {
  const dir = await tempDir();
  const path = join(dir, "sync.lock");
  const lock = await tryLock(path, { staleMs: 100, heartbeatMs: 20 });
  assert.ok(lock);
  await wait(250);
  assert.equal(await held(path, 100), true, "touched every 20 ms, so never stale");
  await lock.release();
});

// ---------------------------------------------------------------- 9. tool errors

test("a tool error never carries the error's own text (it can quote Garmin's reply or a path)", async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const { createServer } = await import("../src/server.ts");
  const dir = await tempDir();
  const rt = await runtimeIn(dir);
  rt.cache.counts = async () => { throw new SyntaxError(`Unexpected token '<', "<html>SECRET-GARMIN-BODY ${dir}/tokens.json" is not valid JSON`); };
  const server = createServer({ rt, syncer: createSyncer(rt) });
  const client = new Client({ name: "t", version: "0" });
  const [x, y] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(x), client.connect(y)]);
  for (const name of ["today", "status"]) {
    const res = (await client.callTool({ name, arguments: {} })) as { content: { text: string }[]; isError?: boolean };
    assert.equal(res.isError, true, name);
    assert.equal(res.content[0]!.text, "iDo could not do that. Something went wrong. Try again later.");
  }
});

// ---------------------------------------------------------------- locks that cannot be stolen

const holder = (text: string): string | undefined => (JSON.parse(text) as { nonce?: string }).nonce;

test("a live lock is never taken because a wait ran out, and a release never deletes the next holder's lock", async () => {
  const dir = await tempDir();
  const path = join(dir, "refresh.lock");
  const a = await tryLock(path, { staleMs: 30_000 });
  assert.ok(a);
  const nonceA = holder(await readFile(path, "utf8"));
  // B and C wait 100 ms for a lock whose owner is alive: they give up, they do not take it.
  await assert.rejects(() => lockWithWait(path, { staleMs: 30_000, waitMs: 100 }), /another process holds the lock/);
  await assert.rejects(() => lockWithWait(path, { staleMs: 30_000, waitMs: 100 }), /another process holds the lock/);
  assert.equal(holder(await readFile(path, "utf8")), nonceA, "still A's");
  await a.release();
  assert.deepEqual(await readdir(dir), []);
  // Then it is free for the next one.
  const next = await lockWithWait(path, { staleMs: 30_000, waitMs: 100 });
  await next.release();
});

test("release acts only on a lock that still holds its own nonce", async () => {
  const dir = await tempDir();
  const path = join(dir, "sync.lock");
  const a = await tryLock(path, { staleMs: 60_000 });
  assert.ok(a);
  // A's file is lost (a cleanup, a takeover after a long pause) and B makes its own.
  await rm(path);
  const b = await tryLock(path, { staleMs: 60_000 });
  assert.ok(b);
  const nonceB = holder(await readFile(path, "utf8"));
  await a.release(); // the old owner lets go late
  assert.equal(holder(await readFile(path, "utf8")), nonceB, "B's lock is still there");
  assert.equal(await held(path, 60_000), true);
  await b.release();
  assert.deepEqual(await readdir(dir), []);
});

test("a heartbeat touches only its own lock", async () => {
  const dir = await tempDir();
  const path = join(dir, "sync.lock");
  const a = await tryLock(path, { staleMs: 60_000, heartbeatMs: 15 });
  assert.ok(a);
  await rm(path);
  await writeFile(path, JSON.stringify({ pid: process.pid, nonce: "someone-else" }));
  const old = new Date(Date.now() - 5 * 60_000);
  await utimes(path, old, old);
  await wait(80);
  assert.ok(Date.now() - (await stat(path)).mtimeMs > 60_000, "another owner's file was not kept fresh by A's heartbeat");
  await a.release();
  assert.ok(await stat(path).then(() => true, () => false), "and A's release left it");
});

test("many processes finding the same stale lock: exactly one takes it over, and it is whole", async () => {
  const dir = await tempDir();
  const path = join(dir, "sync.lock");
  const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" });
  for (let round = 0; round < 10; round++) {
    await writeFile(path, JSON.stringify({ pid: Number(dead.stdout), nonce: "gone" }));
    const got = await Promise.all(Array.from({ length: 40 }, () => tryLock(path, { staleMs: 60_000 })));
    assert.equal(got.filter(Boolean).length, 1, `round ${round}`);
    assert.ok(holder(await readFile(path, "utf8")) !== "gone");
    await got.find(Boolean)!.release();
    assert.deepEqual(await readdir(dir), [], "no aside files are left behind");
  }
});

test("a takeover that finds the lock is not the one it judged stale deletes nothing and leaves no marker", async () => {
  const dir = await tempDir();
  const path = join(dir, "sync.lock");
  const live = await tryLock(path, { staleMs: 60_000 });
  assert.ok(live);
  const before = await readFile(path, "utf8");
  // A slow process judged some earlier file stale; by the time it acts, the lock at the path is B's live one.
  assert.equal(await takeOver(path, JSON.stringify({ pid: 1, nonce: "the-stale-one" }), 60_000), false);
  assert.equal(await readFile(path, "utf8"), before, "untouched");
  assert.deepEqual(await readdir(dir), ["sync.lock"], "no marker left");
  assert.equal(await held(path, 60_000), true);
  // A live lock is not taken over even by a process that holds its exact text: it is not stale.
  assert.equal(await takeOver(path, before, 60_000), false);
  assert.equal(await readFile(path, "utf8"), before);
  // A lock whose owner is dead is.
  const staleText = JSON.stringify({ pid: await deadPid(), nonce: "gone" });
  await live.release();
  await writeFile(path, staleText);
  assert.equal(await takeOver(path, staleText, 60_000), true);
  assert.deepEqual(await readdir(dir), []);
  await live.release(); // late release of a lock that is gone: nothing happens
  assert.deepEqual(await readdir(dir), []);
});

// ---------------------------------------------------------------- a refresh in flight during logout

test("a refresh that was in flight during a logout does not bring tokens.json back", async () => {
  const dir = await tempDir();
  const state = createFileState(join(dir, "tokens.json"));
  const one = { accessToken: "AT-1", refreshToken: "RT-1", expiresAt: NOW - 1000, clientId: "c", displayName: "d" };
  await state.garminTokens.set(one);
  await state.methods.set("garmin");
  const inner = async (): Promise<Response> => {
    await state.wipe(); // logout in another terminal while Garmin is answering
    return new Response(JSON.stringify({ access_token: "AT-2", refresh_token: "RT-2", expires_in: 3600 }), { status: 200 });
  };
  const fetchFn = sharedRefresh(inner, { lockPath: join(dir, "refresh.lock"), tokens: state.garminTokens, replace: state.replaceGarmin, now: () => NOW });
  const res = await fetchFn("https://diauth.garmin.com/di-oauth2-service/oauth/token", { method: "POST", body: "grant_type=refresh_token&client_id=c&refresh_token=RT-1" });
  assert.equal(res.status, 401, "the sign-in code sees a refusal and clears nothing that is there");
  assert.deepEqual(await readdir(dir), [], "no tokens.json, no lock");
});

test("signed out before the refresh is sent: nothing is sent", async () => {
  const dir = await tempDir();
  const state = createFileState(join(dir, "tokens.json"));
  let sent = 0;
  const fetchFn = sharedRefresh(async () => { sent++; return new Response("{}"); }, { lockPath: join(dir, "refresh.lock"), tokens: state.garminTokens, replace: state.replaceGarmin, now: () => NOW });
  const res = await fetchFn("https://diauth.garmin.com/di-oauth2-service/oauth/token", { method: "POST", body: "grant_type=refresh_token&refresh_token=RT-1" });
  assert.equal(res.status, 401);
  assert.equal(sent, 0);
  assert.deepEqual(await readdir(dir), []);
});

test("a refresh request that hangs is aborted before its lock can go stale", async () => {
  const dir = await tempDir();
  const state = createFileState(join(dir, "tokens.json"));
  await state.garminTokens.set({ accessToken: "a", refreshToken: "RT-1", expiresAt: 1, clientId: "c", displayName: "d" });
  let signal: AbortSignal | undefined;
  const hang = (_url: string, init?: RequestInit): Promise<Response> => { signal = init?.signal ?? undefined; return new Promise(() => undefined); };
  const { REFRESH_FETCH_TIMEOUT_MS, REFRESH_LOCK_STALE_MS } = await import("../src/sharedRefresh.ts");
  assert.ok(REFRESH_FETCH_TIMEOUT_MS < REFRESH_LOCK_STALE_MS);
  void sharedRefresh(hang, { lockPath: join(dir, "refresh.lock"), tokens: state.garminTokens, replace: state.replaceGarmin, now: () => NOW })("https://diauth.garmin.com/di-oauth2-service/oauth/token", { method: "POST", body: "grant_type=refresh_token&refresh_token=RT-1" });
  await wait(50);
  assert.ok(signal && !signal.aborted, "a signal is passed on, not yet fired");
});

// ---------------------------------------------------------------- the cache after a logout elsewhere

test("cache.json deleted while the tokens stay: it is not recreated, and the server holds nothing", async () => {
  const dir = await tempDir();
  const { a: server } = await signedInAndSynced(dir);
  await rm(join(dir, "cache.json"));
  await server.cache.upsertDailySummary(demoDailySummary("2026-12-28", 1));
  await server.cache.flush();
  await wait(20);
  assert.equal(await stat(join(dir, "cache.json")).then(() => true, () => false), false);
  assert.equal((await server.cache.counts()).days, 0);
});

test("a process that opened with no sign-in and no cache, then synced after a login elsewhere, writes nothing once that login is logged out", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let calls = 0;
  const gated = async (url: string, init?: RequestInit): Promise<Response> => {
    if (new URL(url).host === "connectapi.garmin.com" && !url.includes("socialProfile") && ++calls > 20) await gate;
    return g.fetch(url, init);
  };
  // Opened signed out, nothing cached; saves are held back (a long delay), so the first one is the sync's last.
  const server = await runtimeIn(dir, { fetch: gated, cacheDelayMs: 600_000 });
  const terminal = await runtimeIn(dir, { fetch: g.fetch });
  await terminal.auth.login({ username: USERNAME, password: PASSWORD }); // login elsewhere
  const sync = createSyncer(server, { clock: g.clock }).start(); // the server syncs; it has pending writes by now
  await wait(150);
  assert.ok(calls > 20);
  await terminal.logout(); // ...and a logout elsewhere
  release();
  const outcome = await sync;
  assert.equal(outcome.ok, false);
  await server.cache.flush();
  await wait(20);
  assert.deepEqual(await readdir(dir), [], "no cache.json, no tokens.json, no lock");
});

test("a file another process saved is noticed even if its time is the same (the check is inode, time and size, not time alone)", async () => {
  const dir = await tempDir();
  const path = join(dir, "cache.json");
  const mine = await FileCache.open(path, 0);
  await mine.upsertDailySummary(demoDailySummary("2026-12-01", 1));
  await mine.flush();
  const second = new Date("2026-12-27T00:00:00Z"); // a whole second: a time that can be set exactly
  await utimes(path, second, second);
  await mine.refresh(); // this process now knows the file as it is, at that time
  assert.equal((await mine.counts()).days, 1);
  // Another process saves a different cache (a new file, a different size) and sets the time to the same value.
  const other = await FileCache.open(path, 0);
  await other.upsertDailySummary(demoDailySummary("2026-12-02", 2));
  await other.flush();
  await utimes(path, second, second);
  await mine.refresh();
  assert.equal((await mine.counts()).days, 2, "the replaced file was read");
});

// ---------------------------------------------------------------- a folder that is not only ours

test("IDO_CONFIG_DIR pointing at a folder with other things in it is never re-permissioned: refused, with what to do", { skip: !posix }, async () => {
  const dir = await tempDir();
  await chmod(dir, 0o755);
  await writeFile(join(dir, "notes.txt"), "mine");
  await assert.rejects(() => ensurePrivateDir(dir), /holds other files.*IDO_CONFIG_DIR/s);
  await assert.rejects(() => writePrivate(join(dir, "tokens.json"), "{}"), /holds other files/);
  assert.equal((await stat(dir)).mode & 0o777, 0o755, "unchanged");
  assert.equal(await stat(join(dir, "tokens.json")).then(() => true, () => false), false);
  // A folder of its own, or one holding only getido's files, is tightened.
  const own = await tempDir();
  await chmod(own, 0o755);
  await writeFile(join(own, "cache.json"), "{}");
  await writeFile(join(own, "sync.lock"), "{}");
  await ensurePrivateDir(own);
  assert.equal((await stat(own)).mode & 0o777, 0o700);
  const empty = await tempDir();
  await chmod(empty, 0o750);
  await ensurePrivateDir(empty);
  assert.equal((await stat(empty)).mode & 0o777, 0o700);
});

// ---------------------------------------------------------------- locks: who is alive decides, not how old the file is

test("a lock whose owner is alive is never taken over, however old its file looks (inside the production bound)", async () => {
  const dir = await tempDir();
  const path = join(dir, "refresh.lock");
  const bound = REFRESH_LOCK_STALE_MS;
  assert.ok(bound >= 10 * 60_000);
  const owner = await tryLock(path, { staleMs: bound });
  assert.ok(owner);
  const before = await readFile(path, "utf8");
  const old = new Date(Date.now() - 2 * 60_000); // far older than any short age rule would allow
  await utimes(path, old, old);
  const got = await Promise.all(Array.from({ length: 30 }, () => tryLock(path, { staleMs: bound })));
  assert.equal(got.filter(Boolean).length, 0);
  assert.equal(await readFile(path, "utf8"), before);
  // The backstop for a reused pid: untouched for longer than the long bound, a live pid or not.
  const ancient = new Date(Date.now() - bound - 60_000);
  await utimes(path, ancient, ancient);
  const taken = await tryLock(path, { staleMs: bound });
  assert.ok(taken, "past the bound");
  await taken.release();
});

for (const [name, hook] of [["between the stat and the read of a lock", "betweenStatAndRead"], ["between the last look and the unlink", "beforeUnlink"]] as const) {
  test(`many contenders for a stale lock, with random delays ${name}: never two holders`, async () => {
    const dir = await tempDir();
    const path = join(dir, "sync.lock");
    const pid = await deadPid();
    hooks[hook] = () => wait(Math.random() * 10);
    try {
      for (let round = 0; round < 50; round++) {
        await writeFile(path, JSON.stringify({ pid, nonce: "gone" }));
        const longAgo = new Date(Date.now() - 3_600_000); // an old file as well as a dead owner: stale by either rule
        await utimes(path, longAgo, longAgo);
        const got = await Promise.all(Array.from({ length: 40 }, () => tryLock(path, { staleMs: REFRESH_LOCK_STALE_MS })));
        assert.equal(got.filter(Boolean).length, 1, `round ${round}`);
        await got.find(Boolean)!.release();
      }
      assert.deepEqual(await readdir(dir), [], "no marker or lock left");
    } finally {
      delete hooks[hook];
    }
  });
}

test("a takeover that stalls (holder alive, marker looks old) is not overtaken: still one holder", async () => {
  const dir = await tempDir();
  const path = join(dir, "sync.lock");
  await writeFile(path, JSON.stringify({ pid: await deadPid(), nonce: "gone" }));
  let stalled = false;
  let resume: () => void = () => undefined;
  const gate = new Promise<void>((r) => { resume = r; });
  hooks.beforeUnlink = async () => { if (!stalled) { stalled = true; await gate; } };
  try {
    const a = tryLock(path, { staleMs: 10 * 60_000 }); // verified the stale lock, about to delete it, then stalls
    while (!(await readdir(dir)).some((n) => n.includes(".takeover."))) await wait(5);
    const marker = join(dir, (await readdir(dir)).find((n) => n.includes(".takeover."))!);
    const old = new Date(Date.now() - 60_000); // well past the 5 s after which an age rule would have reclaimed it
    await utimes(marker, old, old);
    const others = await Promise.all([tryLock(path, { staleMs: 10 * 60_000 }), tryLock(path, { staleMs: 10 * 60_000 })]);
    assert.deepEqual(others, [null, null], "nobody else may take it while the holder is alive");
    resume();
    const lock = await a;
    assert.ok(lock, "the stalled holder carries on and gets the lock");
    assert.equal(await tryLock(path, { staleMs: 10 * 60_000 }), null, "and it is the only holder");
    await lock.release();
    assert.deepEqual(await readdir(dir), []);
  } finally {
    delete hooks.beforeUnlink;
    resume();
  }
});

test("markers left by a cut-short takeover are swept: a dead writer's goes, a live writer's for a gone lock stays", async () => {
  const dir = await tempDir();
  const path = join(dir, "sync.lock");
  await writeFile(`${path}.takeover.deadbeef`, JSON.stringify({ pid: await deadPid(), nonce: "x" }));
  await writeFile(`${path}.takeover.cafe`, JSON.stringify({ pid: process.pid, nonce: "y" }));
  const lock = await tryLock(path, { staleMs: 10 * 60_000 });
  assert.ok(lock);
  assert.deepEqual((await readdir(dir)).sort(), ["sync.lock", "sync.lock.takeover.cafe"]);
  // Once that one is older than the bound it goes too.
  const ancient = new Date(Date.now() - 20 * 60_000);
  await utimes(`${path}.takeover.cafe`, ancient, ancient);
  await lock.release();
  const again = await tryLock(path, { staleMs: 10 * 60_000 });
  assert.ok(again);
  assert.deepEqual(await readdir(dir), ["sync.lock"]);
  await again.release();
});

// ---------------------------------------------------------------- logout and refresh, abort

test("logout waits for a refresh in another process to finish, so the refresh cannot save tokens after the wipe", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  let refreshing = false;
  const slow = async (url: string, init?: RequestInit): Promise<Response> => {
    if (refreshTokenOf(url, init) !== null) { refreshing = true; await gate; }
    return g.fetch(url, init);
  };
  let t = NOW;
  const a = await runtimeIn(dir, { fetch: slow, now: () => t });
  await a.auth.login({ username: USERNAME, password: PASSWORD });
  const b = await runtimeIn(dir, { now: () => t });
  t += 2 * 3_600_000;
  const refresh = a.auth.authedFetch("/usersummary-service/usersummary/daily/me?calendarDate=2026-12-27").catch(() => null);
  while (!refreshing) await wait(5);
  let loggedOut = false;
  const logout = b.logout().then((r) => { loggedOut = true; return r; });
  await wait(150);
  assert.equal(loggedOut, false, "logout is waiting for the refresh");
  release();
  assert.deepEqual(await logout, { lockBusy: false });
  await refresh;
  assert.deepEqual(await readdir(dir), [], "wiped after the refresh, nothing came back");
});

test("logout that cannot get the refresh lock wipes anyway and says so", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const a = await runtimeIn(dir, { fetch: g.fetch });
  await a.auth.login({ username: USERNAME, password: PASSWORD });
  const holder = await tryLock(join(dir, "refresh.lock"), { staleMs: 10 * 60_000 });
  assert.ok(holder);
  assert.deepEqual(await a.logout({ lockWaitMs: 60 }), { lockBusy: true });
  assert.deepEqual(await readdir(dir), ["refresh.lock"], "tokens and cache gone; the other process's lock is its own");
  await holder.release();
});

test("a refresh asked to abort before it is sent sends nothing and takes no lock; its listener does not linger", async () => {
  const dir = await tempDir();
  const state = createFileState(join(dir, "tokens.json"));
  await state.garminTokens.set({ accessToken: "a", refreshToken: "RT-1", expiresAt: 1, clientId: "c", displayName: "d" });
  let sent = 0;
  const fetchFn = sharedRefresh(async () => { sent++; return new Response("{}"); }, { lockPath: join(dir, "refresh.lock"), tokens: state.garminTokens, replace: state.replaceGarmin, now: () => NOW });
  const done = new AbortController();
  done.abort();
  await assert.rejects(() => fetchFn("https://diauth.garmin.com/di-oauth2-service/oauth/token", { method: "POST", body: "grant_type=refresh_token&refresh_token=RT-1", signal: done.signal }), (e: Error) => e.name === "AbortError");
  assert.equal(sent, 0);
  assert.deepEqual(await readdir(dir), ["tokens.json"]);
  // A normal refresh removes its listener from the caller's signal when it is done.
  const live = new AbortController();
  await fetchFn("https://diauth.garmin.com/di-oauth2-service/oauth/token", { method: "POST", body: "grant_type=refresh_token&refresh_token=RT-1", signal: live.signal });
  assert.equal(getEventListeners(live.signal, "abort").length, 0);
});

test("a refresh answer that starts is read to the end and saved, even if the timeout or the caller aborts meanwhile", async () => {
  const dir = await tempDir();
  const state = createFileState(join(dir, "tokens.json"));
  await state.garminTokens.set({ accessToken: "AT-1", refreshToken: "RT-1", expiresAt: 1, clientId: "c", displayName: "d" });
  const body = JSON.stringify({ access_token: "AT-2", refresh_token: "RT-2", expires_in: 3600 });
  let seen: AbortSignal | undefined;
  const inner = async (_url: string, init?: RequestInit): Promise<Response> => {
    seen = init?.signal ?? undefined;
    // Headers now, the body 150 ms later.
    return new Response(new ReadableStream({ async start(c) { await wait(150); c.enqueue(new TextEncoder().encode(body)); c.close(); } }), { status: 200 });
  };
  const caller = new AbortController();
  const fetchFn = sharedRefresh(inner, { lockPath: join(dir, "refresh.lock"), tokens: state.garminTokens, replace: state.replaceGarmin, now: () => NOW, fetchTimeoutMs: 40 });
  const pending = fetchFn("https://diauth.garmin.com/di-oauth2-service/oauth/token", { method: "POST", body: "grant_type=refresh_token&refresh_token=RT-1", signal: caller.signal });
  const res = await pending;
  caller.abort(); // the caller gives up while the body is still arriving (and the 40 ms timeout has long passed)
  assert.equal(seen?.aborted, false, "the request was not aborted after its answer began");
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { access_token: string }).access_token, "AT-2");
  assert.equal((await state.garminTokens.get())?.refreshToken, "RT-2", "the rotated tokens were saved");
});
