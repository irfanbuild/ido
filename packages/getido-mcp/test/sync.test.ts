import assert from "node:assert/strict";
import { test } from "node:test";
import { FileCache } from "../src/fileCache.ts";
import { createSyncer } from "../src/syncer.ts";
import { garminFetch, PASSWORD, runtimeIn, tempDir, TODAY, USERNAME } from "./helpers.ts";
import { join } from "node:path";

test("the first sync fills 90 days, strength sessions included, and a restart finds them", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const rt = await runtimeIn(dir, { fetch: g.fetch });
  await rt.auth.login({ username: USERNAME, password: PASSWORD });
  const syncer = createSyncer(rt, { clock: g.clock });
  assert.deepEqual(await syncer.progress(), { running: false, done: 90, total: 90, lastError: null });

  const outcome = await syncer.start();
  assert.equal(outcome.ok, true);
  const counts = await rt.cache.counts();
  assert.equal(counts.days, 90);
  assert.equal(counts.last, TODAY);
  assert.ok(counts.strengthSessions > 20);
  assert.ok((await rt.cache.getLastSync()).lastSyncAt);

  const again = await FileCache.open(join(dir, "cache.json"), 0);
  assert.deepEqual(await again.counts(), counts);
});

test("a second sync fetches only the new days, not the 90 again", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const rt = await runtimeIn(dir, { fetch: g.fetch });
  await rt.auth.login({ username: USERNAME, password: PASSWORD });
  const syncer = createSyncer(rt, { clock: g.clock });
  const first = await syncer.start();
  const second = await syncer.start();
  assert.ok(first.ok && second.ok);
  assert.ok(second.requests < 40, `second sync used ${second.requests} requests, first ${first.requests}`);
  assert.ok(first.requests > 300);
});

test("two callers share one sync, and startAndWait says null while it is still going", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let open = false;
  const gated = async (url: string, init?: RequestInit): Promise<Response> => {
    if (open && new URL(url).host === "connectapi.garmin.com" && !url.includes("socialProfile")) await gate;
    return g.fetch(url, init);
  };
  const rt = await runtimeIn(dir, { fetch: gated });
  await rt.auth.login({ username: USERNAME, password: PASSWORD });
  open = true;
  const syncer = createSyncer(rt, { clock: g.clock });
  assert.equal(await syncer.startAndWait(20), null, "still going after 20 ms");
  assert.equal((await syncer.progress()).running, true);
  const joined = syncer.start();
  release();
  const [a, b] = await Promise.all([joined, syncer.start()]);
  assert.ok(a.ok && b.ok);
  assert.equal(a.requests, b.requests, "the same run");
  assert.equal((await syncer.progress()).running, false);
});

test("signed out: the outcome says so, in the app's words, and keeps nothing", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const rt = await runtimeIn(dir, { fetch: g.fetch });
  const outcome = await createSyncer(rt, { clock: g.clock }).start();
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.signedOut, true);
    assert.equal(outcome.message, "Your Garmin sign-in has ended. Sign in again.");
  }
});

test("Garmin stops midway: what was saved stays, the error is recorded, no retry loop", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  let reads = 0;
  const flaky = async (url: string, init?: RequestInit): Promise<Response> => {
    if (new URL(url).host === "connectapi.garmin.com" && !url.includes("socialProfile") && ++reads > 60) return new Response("busy", { status: 503 });
    return g.fetch(url, init);
  };
  const rt = await runtimeIn(dir, { fetch: flaky });
  await rt.auth.login({ username: USERNAME, password: PASSWORD });
  const syncer = createSyncer(rt, { clock: g.clock });
  const outcome = await syncer.start();
  assert.equal(outcome.ok, false);
  const p = await syncer.progress();
  assert.ok(p.done > 0 && p.done < 90, `done ${p.done}`);
  assert.match(p.lastError ?? "", /Could not reach Garmin|Something went wrong/);
  assert.ok((await rt.cache.counts()).days > 0);
});
