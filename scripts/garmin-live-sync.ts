// Live sync check, run by the owner on a laptop (see src/garmin/data/README.md). Restores the stored
// tokens, syncs a range into a SQLite file outside the repo, syncs it again, and prints the
// numbers the ticket asks for. No range: the default 90 day syncRecent.
//   pnpm garmin:live-sync [--from YYYY-MM-DD --to YYYY-MM-DD] [--show-session YYYY-MM-DD] [--db path]
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { NodeSqliteDriver } from "../src/cache/drivers/nodeSqlite.ts";
import { SqliteCache } from "../src/cache/sqliteCache.ts";
import { Blocked, createGarminAuth, formatDiagnostic, GarminAuthError, ManualCookieJar } from "../src/garmin/auth/index.ts";
import { createGarminData, mapStrengthSets, rawStrengthSets, type SyncResult } from "../src/garmin/data/index.ts";
import { addDays, localDateOf, isDate } from "../src/garmin/data/dates.ts";
import { FileTokenStore } from "./fileTokenStore.ts";

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const from = arg("--from"), to = arg("--to"), show = arg("--show-session");
const dbPath = arg("--db") ?? join(homedir(), ".ido-dev", "cache.db");
const bad = [from, to, show].some((d) => d !== undefined && !isDate(d)) || (from === undefined) !== (to === undefined);
if (bad) { console.error("usage: pnpm garmin:live-sync [--from YYYY-MM-DD --to YYYY-MM-DD] [--show-session YYYY-MM-DD] [--db path]"); process.exit(2); }

const auth = createGarminAuth({
  fetch: (url, init) => fetch(url, init), store: new FileTokenStore(process.env.IDO_TOKEN_FILE), cookies: new ManualCookieJar(),
  randomBytes: (n) => new Uint8Array(randomBytes(n)), now: () => Date.now(),
});
mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
const driver = new NodeSqliteDriver(dbPath);

try {
  const session = await auth.restore();
  const cache = await SqliteCache.open(driver);
  const data = createGarminData({ authedFetch: (p) => auth.authedFetch(p), displayName: session.displayName, cache });
  const range = from && to ? { from, to } : { from: addDays(localDateOf(Date.now()), -89), to: localDateOf(Date.now()) };
  const run = (): Promise<SyncResult> => (from && to ? data.syncRange({ from, to }) : data.syncRecent({ now: Date.now() }));
  const pass = async (label: string): Promise<boolean> => {
    const started = Date.now();
    const r = await run();
    console.log(`${label}: ${r.requests} requests, ${((Date.now() - started) / 1000).toFixed(1)} s${r.ok ? "" : ", FAILED"}`);
    if (!r.ok) {
      console.error(`not synced: ${r.notSynced.from} to ${r.notSynced.to}`);
      throw r.error;
    }
    return true;
  };
  await pass("first sync");
  await pass("second sync");

  console.log(`database: ${dbPath}`);
  for (const t of ["activities", "strength_sets", "daily_summary", "sync_state"]) {
    console.log(`rows ${t}: ${(await driver.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))[0]!.n}`);
  }
  const sessions = await data.getStrengthSessions(range);
  console.log(`strength sessions ${range.from} to ${range.to}: ${sessions.length}`);
  const sets = sessions.flatMap((s) => s.sets);
  console.log(`strength sets: ${sets.length}, missing weight: ${sets.filter((s) => s.weightKg === null).length}, missing reps: ${sets.filter((s) => s.reps === null).length}`);
  console.log("days with a null field, per column:");
  const cols = ["steps", "step_goal", "resting_hr", "avg_stress", "body_battery_high", "body_battery_low", "sleep_seconds", "sleep_score", "hrv_last_night_avg", "hrv_status"];
  const nulls = await driver.all<Record<string, number>>(`SELECT ${cols.map((c) => `SUM(${c} IS NULL) AS ${c}`).join(", ")} FROM daily_summary WHERE date BETWEEN ? AND ?`, [range.from, range.to]);
  for (const c of cols) console.log(`  ${c}: ${nulls[0]?.[c] ?? 0}`);

  // The last 7 days of the range: workout names, the sleep window in local time, Training Readiness.
  const week = { from: addDays(range.to, -6), to: range.to };
  console.log(`last 7 days, ${week.from} to ${week.to}:`);
  const weekActs = await data.getActivities(week);
  console.log(`  activities (${weekActs.length}):`);
  for (const a of weekActs) console.log(`    ${a.startLocal ?? "no start"}  ${a.type ?? "no type"}  name: ${a.name ?? "null"}`);
  console.log("  per day: sleep start -> end (local), readiness score and level:");
  for (const d of await data.getDailySummaries(week)) {
    console.log(`    ${d.date}  sleep ${d.sleepStartLocal ?? "null"} -> ${d.sleepEndLocal ?? "null"}  readiness ${d.trainingReadiness ?? "null"} ${d.trainingReadinessLevel ?? "null"}`);
  }
  const newCols: [string, string][] = [["activities", "name"], ["daily_summary", "sleep_start_utc"], ["daily_summary", "sleep_end_utc"], ["daily_summary", "sleep_start_local"],
    ["daily_summary", "sleep_end_local"], ["daily_summary", "training_readiness"], ["daily_summary", "training_readiness_level"]];
  console.log("null count per new column, last 7 days:");
  for (const [table, col] of newCols) {
    const where = table === "activities" ? "substr(start_local, 1, 10) BETWEEN ? AND ?" : "date BETWEEN ? AND ?";
    const n = (await driver.all<{ n: number | null }>(`SELECT SUM(${col} IS NULL) AS n FROM ${table} WHERE ${where}`, [week.from, week.to]))[0]?.n ?? 0;
    console.log(`  ${table}.${col}: ${n}`);
  }

  if (show) {
    const lifts = await data.getStrengthSessions({ from: show, to: show });
    if (lifts.length === 0) console.log(`no strength session on ${show}`);
    const req = data.requester; // the same pacer as the sync passes
    for (const l of lifts) {
      const body = await rawStrengthSets((p) => req.get(p), l.activity.id);
      const rawSets = (body as { exerciseSets?: { weight?: unknown }[] } | null)?.exerciseSets ?? [];
      const mapped = mapStrengthSets(l.activity.id, body);
      const pairs = new Map<string, string>();
      rawSets.forEach((s, i) => pairs.set(String(s.weight ?? "missing"), String(mapped[i]?.weightKg ?? "null")));
      console.log(`session ${l.activity.id} on ${show}: raw weight -> kg`);
      for (const [r, kg] of pairs) console.log(`  ${r} -> ${kg}`);
    }
  }
} catch (e) {
  console.error(e instanceof GarminAuthError ? `${e.name}: ${e.message}` : e instanceof Error ? e.message : "failed");
  if (e instanceof Blocked && e.diagnostic) console.error(`Diagnostic (safe to paste into the PR):\n${formatDiagnostic(e.diagnostic)}`);
  process.exitCode = 1;
} finally {
  driver.close();
}
