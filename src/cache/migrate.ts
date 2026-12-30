import { migration001 } from "./migrations/001_init.ts";
import { migration002 } from "./migrations/002_name_sleep_readiness.ts";
import type { SqlDriver } from "./types.ts";

// Numbered, in order. The applied number is kept in SQLite's user_version.
export const MIGRATIONS: string[][] = [migration001, migration002];

export async function migrate(driver: SqlDriver): Promise<number> {
  const [row] = await driver.all<{ user_version: number }>("PRAGMA user_version");
  const current = Number(row?.user_version ?? 0);
  for (let i = current; i < MIGRATIONS.length; i++) {
    await driver.transaction(async () => {
      for (const sql of MIGRATIONS[i]!) await driver.exec(sql);
      await driver.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
  return MIGRATIONS.length;
}
