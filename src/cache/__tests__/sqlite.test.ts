import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSqliteDriver } from "../drivers/nodeSqlite.ts";
import { migrate } from "../migrate.ts";
import { SqliteCache } from "../sqliteCache.ts";
import { cacheSuite } from "./cacheSuite.ts";

const dirs: string[] = [];
const drivers: NodeSqliteDriver[] = [];
const tempDb = (): string => { const d = mkdtempSync(join(tmpdir(), "ido-cache-")); dirs.push(d); return join(d, "cache.db"); };
afterAll(() => { for (const d of drivers) d.close(); for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

cacheSuite("SQLite (NodeSqliteDriver, temp file)", async () => {
  const driver = new NodeSqliteDriver(tempDb());
  drivers.push(driver);
  return SqliteCache.open(driver);
});

describe("migration", () => {
  const tables = async (d: NodeSqliteDriver) => (await d.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).map((r) => r.name);
  it("creates the four tables on an empty database and is a no-op the second time", async () => {
    const driver = new NodeSqliteDriver(tempDb());
    drivers.push(driver);
    expect(await tables(driver)).toEqual([]);
    await migrate(driver);
    expect(await tables(driver)).toEqual(["activities", "daily_summary", "strength_sets", "sync_state"]);
    await driver.run("INSERT INTO sync_state (key, value) VALUES ('k', 'v')");
    await migrate(driver);
    expect(await tables(driver)).toEqual(["activities", "daily_summary", "strength_sets", "sync_state"]);
    expect(await driver.all("SELECT * FROM sync_state")).toEqual([{ key: "k", value: "v" }]);
    expect((await driver.all<{ user_version: number }>("PRAGMA user_version"))[0]!.user_version).toBe(2);
  });
  it("rolls a transaction back when it throws", async () => {
    const driver = new NodeSqliteDriver(tempDb());
    drivers.push(driver);
    await migrate(driver);
    await expect(driver.transaction(async () => { await driver.run("INSERT INTO sync_state (key, value) VALUES ('a', 'b')"); throw new Error("x"); })).rejects.toThrow("x");
    expect(await driver.all("SELECT * FROM sync_state")).toEqual([]);
  });
});
