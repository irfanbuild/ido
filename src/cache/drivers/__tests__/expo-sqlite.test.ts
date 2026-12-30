// ExpoSqliteDriver against a mock of expo-sqlite (backed by node:sqlite), through the same Cache
// contract suite and migration checks the Node driver passes.
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../../migrate.ts";
import { SqliteCache } from "../../sqliteCache.ts";
import { cacheSuite } from "../../__tests__/cacheSuite.ts";
import { ExpoSqliteDriver } from "../expo-sqlite.ts";

type Bind = string | number | null;
const opened: DatabaseSync[] = [];
jest.mock("expo-sqlite", () => {
  const { DatabaseSync: Db } = require("node:sqlite") as typeof import("node:sqlite");
  return {
    openDatabaseAsync: async () => {
      const db = new Db(":memory:");
      opened.push(db);
      return {
        execAsync: async (sql: string) => void db.exec(sql),
        runAsync: async (sql: string, params: Bind[] = []) => ({ changes: Number(db.prepare(sql).run(...params).changes), lastInsertRowId: 0 }),
        getAllAsync: async (sql: string, params: Bind[] = []) => db.prepare(sql).all(...params),
        closeAsync: async () => db.close(),
      };
    },
  };
});

cacheSuite("SQLite (ExpoSqliteDriver over a mocked expo-sqlite)", async () => SqliteCache.open(await ExpoSqliteDriver.open()));

describe("ExpoSqliteDriver", () => {
  it("migrates, and rolls a transaction back when it throws", async () => {
    const driver = await ExpoSqliteDriver.open();
    await migrate(driver);
    await expect(driver.transaction(async () => { await driver.run("INSERT INTO sync_state (key, value) VALUES ('a', 'b')"); throw new Error("x"); })).rejects.toThrow("x");
    expect(await driver.all("SELECT * FROM sync_state")).toEqual([]);
    await driver.transaction(async () => { await driver.run("INSERT INTO sync_state (key, value) VALUES ('a', 'b')"); });
    expect(await driver.all("SELECT * FROM sync_state")).toEqual([{ key: "a", value: "b" }]);
  });
  it("queues overlapping transactions instead of issuing a second BEGIN", async () => {
    const driver = await ExpoSqliteDriver.open();
    await migrate(driver);
    const put = (k: string) => driver.transaction(async () => { await driver.run("INSERT INTO sync_state (key, value) VALUES (?, 'v')", [k]); });
    await Promise.all([put("a"), put("b"), put("c")]);
    expect((await driver.all("SELECT key FROM sync_state ORDER BY key")).map((r) => r.key)).toEqual(["a", "b", "c"]);
  });
});
afterAll(() => { for (const d of opened) try { d.close(); } catch { /* already closed */ } });
