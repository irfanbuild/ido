// Live Today check, run by the owner on a laptop: signs in from the stored tokens, syncs the 104 days
// ending on --as-of (90 shown days plus 14 for the first baseline) through syncRange, runs the Today
// rules for each of the 90 days with that day as the clock, and prints one line per day plus the mix.
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --disable-warning=ExperimentalWarning scripts/garmin-live-today.ts --as-of YYYY-MM-DD [--db path]
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { NodeSqliteDriver } from "../src/cache/drivers/nodeSqlite.ts";
import { SqliteCache } from "../src/cache/sqliteCache.ts";
import { Blocked, createGarminAuth, formatDiagnostic, GarminAuthError, ManualCookieJar } from "../src/garmin/auth/index.ts";
import { createGarminData } from "../src/garmin/data/index.ts";
import { addDays, eachDate, isDate } from "../src/garmin/data/dates.ts";
import { evaluateToday, type SignalKey, type VerdictKind } from "../src/today/index.ts";
import { FileTokenStore } from "./fileTokenStore.ts";

const SHOWN_DAYS = 90, BASELINE_DAYS = 14;
const arg = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const asOf = arg("--as-of");
if (asOf === undefined || !isDate(asOf)) { console.error("usage: node scripts/garmin-live-today.ts --as-of YYYY-MM-DD [--db path]"); process.exit(2); }
const dbPath = arg("--db") ?? join(homedir(), ".ido-dev", "cache.db");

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
  const range = { from: addDays(asOf, 1 - SHOWN_DAYS - BASELINE_DAYS), to: asOf };
  const started = Date.now();
  const run = await data.syncRange(range);
  console.log(`synced ${range.from} to ${range.to}: ${run.requests} requests, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (!run.ok) { console.error(`not synced: ${run.notSynced.from} to ${run.notSynced.to}`); throw run.error; }

  const summaries = await data.getDailySummaries(range);
  const counts: Record<VerdictKind, number> = { clear: 0, steady: 0, low: 0, insufficient: 0 };
  const offCounts: Record<SignalKey, number> = { hrv: 0, restingHeartRate: 0, sleep: 0, bodyBattery: 0, stress: 0 };
  let shownDays = 0;
  for (const date of eachDate(addDays(asOf, 1 - SHOWN_DAYS), asOf)) {
    // The day is the clock: local noon of that date, and only days up to it are known.
    const view = evaluateToday(summaries.filter((s) => s.date <= date), Date.parse(`${date}T12:00:00`));
    if (view === null) { console.log(`${date}  no day with HRV and sleep yet`); counts.insufficient++; continue; }
    shownDays++;
    counts[view.verdict.kind]++;
    for (const k of view.verdict.off) offCounts[k]++;
    const off = view.verdict.off.length === 0 ? "none off" : `off: ${view.verdict.off.join(", ")}`;
    console.log(`${date}  ${view.verdict.kind === "insufficient" ? "no verdict" : view.verdict.headline}  [${off}]${view.label ? `  (${view.label})` : ""}`);
  }
  const pct = (n: number): string => `${n} (${((100 * n) / SHOWN_DAYS).toFixed(1)}%)`;
  console.log(`\nMix over ${SHOWN_DAYS} days to ${asOf} (${shownDays} with a shown day):`);
  console.log(`  all clear:     ${pct(counts.clear)}`);
  console.log(`  mostly steady: ${pct(counts.steady)}`);
  console.log(`  recovery low:  ${pct(counts.low)}`);
  console.log(`  no verdict:    ${pct(counts.insufficient)}`);
  console.log("Days each signal was off:");
  for (const [k, n] of Object.entries(offCounts)) console.log(`  ${k}: ${n}`);
} catch (e) {
  console.error(e instanceof GarminAuthError ? `${e.name}: ${e.message}` : e instanceof Error ? e.message : "failed");
  if (e instanceof Blocked && e.diagnostic) console.error(`Diagnostic (safe to paste into the PR):\n${formatDiagnostic(e.diagnostic)}`);
  process.exitCode = 1;
} finally {
  driver.close();
}
