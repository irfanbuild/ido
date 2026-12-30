import assert from "node:assert/strict";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { configDir } from "../src/paths.ts";
import { FileCache } from "../src/fileCache.ts";
import { createFileState } from "../src/state.ts";
import { NOW, TODAY, tempDir, writeDemoCache } from "./helpers.ts";

const mode = async (path: string): Promise<number> => (await stat(path)).mode & 0o777;

test("the config folder: IDO_CONFIG_DIR, then XDG, then the platform's place", () => {
  assert.equal(configDir({ env: { IDO_CONFIG_DIR: "/x/y" }, platform: "linux", home: "/home/a" }), "/x/y");
  assert.equal(configDir({ env: { XDG_CONFIG_HOME: "/cfg" }, platform: "linux", home: "/home/a" }), "/cfg/getido");
  assert.equal(configDir({ env: {}, platform: "linux", home: "/home/a" }), "/home/a/.config/getido");
  assert.equal(configDir({ env: {}, platform: "darwin", home: "/Users/a" }), "/Users/a/.config/getido");
  assert.equal(configDir({ env: { APPDATA: "C:\\Users\\a\\AppData\\Roaming" }, platform: "win32", home: "C:\\Users\\a" }), join("C:\\Users\\a\\AppData\\Roaming", "getido"));
});

test("tokens are saved to one private file, in a private folder, and cleared one way at a time", async () => {
  const dir = join(await tempDir(), "getido");
  const state = createFileState(join(dir, "tokens.json"));
  assert.equal(await state.garminTokens.get(), null);
  const tokens = { accessToken: "a", refreshToken: "r", expiresAt: 5, clientId: "c", displayName: "d" };
  await state.garminTokens.set(tokens);
  await state.methods.set("garmin");
  assert.equal(await mode(join(dir, "tokens.json")), 0o600);
  assert.equal(await mode(dir), 0o700);
  assert.deepEqual(await state.garminTokens.get(), tokens);
  assert.equal(await state.methods.get(), "garmin");
  await state.personalTokens.set({ apiKey: "k", accessToken: "t", expiresAt: 9, displayName: "p" });
  await state.garminTokens.clear();
  assert.equal(await state.garminTokens.get(), null);
  assert.equal((await state.personalTokens.get())?.apiKey, "k");
  await state.personalTokens.clear();
  await state.methods.clear();
  assert.deepEqual((await readdir(dir)), [], "the file goes when nothing is left in it");
});

test("a damaged or foreign tokens file reads as not signed in", async () => {
  const { writeFile } = await import("node:fs/promises");
  const dir = await tempDir();
  const path = join(dir, "tokens.json");
  const state = createFileState(path);
  await writeFile(path, "{not json");
  assert.equal(await state.garminTokens.get(), null);
  await writeFile(path, JSON.stringify({ garmin: { accessToken: 1 } }));
  assert.equal(await state.garminTokens.get(), null);
  assert.equal(await state.methods.get(), "garmin");
});

test("the cache survives a restart, is private, and clear deletes the file", async () => {
  const dir = await tempDir();
  const path = join(dir, "cache.json");
  await writeDemoCache(path);
  assert.equal(await mode(path), 0o600);
  const again = await FileCache.open(path, 0);
  const counts = await again.counts();
  assert.equal(counts.days, 90);
  assert.equal(counts.last, TODAY);
  assert.ok(counts.strengthSessions > 20);
  assert.equal((await again.getLastSync()).lastSyncAt, new Date(NOW).toISOString());
  await again.clear();
  assert.deepEqual(await readdir(dir), []);
  assert.equal((await FileCache.open(path, 0).then((c) => c.counts())).days, 0);
});

test("a cache file from another version, or a damaged one, opens empty", async () => {
  const { writeFile } = await import("node:fs/promises");
  const dir = await tempDir();
  const path = join(dir, "cache.json");
  await writeFile(path, JSON.stringify({ version: 99, activities: [], summaries: [] }));
  assert.equal((await (await FileCache.open(path, 0)).counts()).days, 0);
  await writeFile(path, "garbage");
  assert.equal((await (await FileCache.open(path, 0)).counts()).days, 0);
});

test("a cache written by another process is picked up, unless this one has unsaved writes", async () => {
  const dir = await tempDir();
  const path = join(dir, "cache.json");
  const mine = await FileCache.open(path, 0);
  await mine.upsertDailySummary({ ...(await import("../../../src/demo/data.ts")).demoDailySummary("2026-12-01", 3) });
  await mine.flush();
  assert.equal((await mine.counts()).days, 1);

  // Another process (`getido-mcp sync`) writes two more days.
  const other = await FileCache.open(path, 0);
  await other.upsertDailySummary((await import("../../../src/demo/data.ts")).demoDailySummary("2026-12-02", 4));
  await other.upsertDailySummary((await import("../../../src/demo/data.ts")).demoDailySummary("2026-12-03", 5));
  await new Promise((r) => setTimeout(r, 20)); // the file's time moves on
  await other.flush();

  await mine.refresh();
  assert.equal((await mine.counts()).days, 3);
  // Unsaved work of its own is never thrown away by a refresh.
  const slow = await FileCache.open(path, 10_000);
  await slow.upsertDailySummary((await import("../../../src/demo/data.ts")).demoDailySummary("2026-12-04", 6));
  await slow.refresh();
  assert.equal((await slow.counts()).days, 4);
  await slow.flush();
});
