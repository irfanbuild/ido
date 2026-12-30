// SqlDriver over expo-sqlite's async API, for the app. Jest runs it against a mock of expo-sqlite
// (src/cache/drivers/__tests__); the real binding is first exercised on the phone.
import { openDatabaseAsync, type SQLiteBindValue, type SQLiteDatabase } from "expo-sqlite";
import type { SqlDriver, SqlValue } from "../types.ts";

export const DB_NAME = "ido-cache.db";

export class ExpoSqliteDriver implements SqlDriver {
  private db: SQLiteDatabase;
  private tail: Promise<unknown> = Promise.resolve();
  constructor(db: SQLiteDatabase) { this.db = db; }
  static async open(name: string = DB_NAME): Promise<ExpoSqliteDriver> {
    return new ExpoSqliteDriver(await openDatabaseAsync(name));
  }
  exec(sql: string): Promise<void> { return this.db.execAsync(sql); }
  async run(sql: string, params: SqlValue[] = []): Promise<{ changes: number }> {
    return { changes: (await this.db.runAsync(sql, params as SQLiteBindValue[])).changes };
  }
  all<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    return this.db.getAllAsync<T>(sql, params as SQLiteBindValue[]);
  }
  // BEGIN and COMMIT on the one connection, as NodeSqliteDriver does. Transactions queue behind each
  // other so two writers never issue a second BEGIN.
  transaction<T>(fn: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      await this.db.execAsync("BEGIN");
      try {
        const out = await fn();
        await this.db.execAsync("COMMIT");
        return out;
      } catch (e) {
        await this.db.execAsync("ROLLBACK");
        throw e;
      }
    };
    const next = this.tail.then(run, run);
    this.tail = next.catch(() => undefined);
    return next;
  }
  close(): Promise<void> { return this.db.closeAsync(); }
}
