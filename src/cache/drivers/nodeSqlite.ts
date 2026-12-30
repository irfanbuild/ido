// SqlDriver over Node's built-in node:sqlite (Node 24). For Jest and the live script only: the app
// uses the expo-sqlite driver. Do not import this file from app code.
import { DatabaseSync } from "node:sqlite";
import type { SqlDriver, SqlValue } from "../types.ts";

export class NodeSqliteDriver implements SqlDriver {
  private db: DatabaseSync;
  constructor(path: string = ":memory:") { this.db = new DatabaseSync(path); }
  async exec(sql: string): Promise<void> { this.db.exec(sql); }
  async run(sql: string, params: SqlValue[] = []): Promise<{ changes: number }> {
    return { changes: Number(this.db.prepare(sql).run(...params).changes) };
  }
  async all<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...params) as T[];
  }
  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    this.db.exec("BEGIN");
    try {
      const out = await fn();
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  close(): void { this.db.close(); }
}
