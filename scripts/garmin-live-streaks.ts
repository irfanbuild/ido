// Live streaks check, run by the owner on a laptop. Restores the stored tokens, syncs the
// range into a temporary in-memory cache with syncRange and prints what the streak rules
// (src/streaks/) compute for one date. --as-of is required, so a rerun gives the same numbers. --from
// (default 2026-09-04) is the first day synced: badges and the streak only
// see history from there.
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --disable-warning=ExperimentalWarning scripts/garmin-live-streaks.ts --as-of YYYY-MM-DD [--from YYYY-MM-DD]
import { randomBytes } from "node:crypto";
import { MemoryCache } from "../src/cache/index.ts";
import { Blocked, createGarminAuth, formatDiagnostic, GarminAuthError, ManualCookieJar } from "../src/garmin/auth/index.ts";
import { createGarminData } from "../src/garmin/data/index.ts";
import { isDate } from "../src/garmin/data/dates.ts";
import { badges, card, lastWeeks, sessionsUpTo, streakAt, WEEKLY_TARGET } from "../src/streaks/index.ts";
import { FileTokenStore } from "./fileTokenStore.ts";

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const asOf = arg("--as-of"), from = arg("--from") ?? "2026-09-04";
if (!asOf || !isDate(asOf) || !isDate(from) || from > asOf) {
  console.error("usage: node scripts/garmin-live-streaks.ts --as-of YYYY-MM-DD [--from YYYY-MM-DD]");
  process.exit(2);
}

const auth = createGarminAuth({
  fetch: (url, init) => fetch(url, init), store: new FileTokenStore(process.env.IDO_TOKEN_FILE), cookies: new ManualCookieJar(),
  randomBytes: (n) => new Uint8Array(randomBytes(n)), now: () => Date.now(),
});

try {
  const { displayName: me } = await auth.restore();
  const cache = new MemoryCache();
  const data = createGarminData({ authedFetch: (p) => auth.authedFetch(p), displayName: me, cache });
  const result = await data.syncRange({ from, to: asOf });
  console.log(`synced ${from} to ${asOf}: ${result.requests} requests`);
  if (!result.ok) { console.error(`not synced: ${result.notSynced.from} to ${result.notSynced.to}`); throw result.error; }

  const sessions = await data.getStrengthSessions({ from, to: asOf });
  const s = streakAt(sessions, asOf);
  console.log(`\nas of ${asOf} (target ${WEEKLY_TARGET} sessions a week, weeks start Monday)`);
  console.log(`streak: ${s.streak} week${s.streak === 1 ? "" : "s"}`);
  const weeks = lastWeeks(sessions, asOf, 8);
  console.log(`\nlast 8 weeks (hits ${weeks.filter((w) => w.sessions >= WEEKLY_TARGET).length} of 8):`);
  for (const w of weeks) console.log(`  ${w.start}  ${String(w.sessions).padStart(2)} sessions  ${w.sessions >= WEEKLY_TARGET ? "hit" : "-"}${w.end >= asOf ? "  (in progress)" : ""}`);
  console.log(`\ncard line: ${card(sessions, asOf).text}`);
  console.log(`\nsessions to date: ${sessionsUpTo(sessions, asOf).length}`);
  console.log("\nbadges:");
  for (const b of badges(sessions, asOf)) console.log(`  ${b.name.padEnd(16)} ${b.earned ? `earned ${b.date}` : `not yet, ${b.text}`}`);
} catch (e) {
  console.error(e instanceof GarminAuthError ? `${e.name}: ${e.message}` : e instanceof Error ? e.message : "failed");
  if (e instanceof Blocked && e.diagnostic) console.error(`Diagnostic (safe to paste into the PR):\n${formatDiagnostic(e.diagnostic)}`);
  process.exitCode = 1;
}
