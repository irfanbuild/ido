// Live strength check, run by the owner on a laptop. Restores the stored tokens, syncs the
// range into a temporary in-memory cache with syncRange and prints what the Progress tab
// computes: weekly volume, the per lift table, fallback names, sets with missing reps, and with
// --session every working set of that day's session. The range is required, so a rerun gives the same numbers.
//   pnpm garmin:live-strength --from YYYY-MM-DD --to YYYY-MM-DD [--session YYYY-MM-DD]
import { randomBytes } from "node:crypto";
import { MemoryCache } from "../src/cache/index.ts";
import { Blocked, createGarminAuth, formatDiagnostic, GarminAuthError, ManualCookieJar } from "../src/garmin/auth/index.ts";
import { createGarminData } from "../src/garmin/data/index.ts";
import { isDate } from "../src/garmin/data/dates.ts";
import { displayName, fmtKg, isUnlabelled, isWorking, setVolume, summarize, tonnes } from "../src/strength/index.ts";
import { FileTokenStore } from "./fileTokenStore.ts";

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const from = arg("--from"), to = arg("--to"), day = arg("--session");
if (!from || !to || !isDate(from) || !isDate(to) || (day !== undefined && !isDate(day))) {
  console.error("usage: pnpm garmin:live-strength --from YYYY-MM-DD --to YYYY-MM-DD [--session YYYY-MM-DD]");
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
  const result = await data.syncRange({ from, to });
  console.log(`synced ${from} to ${to}: ${result.requests} requests`);
  if (!result.ok) { console.error(`not synced: ${result.notSynced.from} to ${result.notSynced.to}`); throw result.error; }

  const sessions = await data.getStrengthSessions({ from, to });
  const p = summarize(sessions, { from, to });
  console.log(`\nstrength sessions: ${p.sessionCount}`);
  console.log("\nweekly volume (Monday start, local time):");
  for (const w of p.weeks) console.log(`  ${w.start} to ${w.end}  ${tonnes(w.volumeKg).padStart(5)} t  ${String(w.sessions).padStart(2)} sessions  ${w.full ? "full" : "part"}`);
  console.log(`headline: ${p.headline.text}`);
  console.log("\nlifts (best working-set weight per session):");
  for (const l of p.lifts) console.log(`  ${l.name.padEnd(22)} ${String(l.sessions).padStart(3)} sessions  ${fmtKg(l.first)} -> ${fmtKg(l.latest)} kg  ${l.changePercent}%  ${l.status.kind}  ${l.run} at this weight`);
  if (p.unlabelled) console.log(`  Unlabelled: ${p.unlabelled.sets} sets, ${tonnes(p.unlabelled.volumeKg)} t`);
  console.log(`insight: ${p.insight ?? "none"}`);
  console.log(`\nkeys that used the title-case fallback (${p.fallbackKeys.length}): ${p.fallbackKeys.join(", ") || "none"}`);
  console.log(`working sets with missing reps: ${p.missingReps}`);

  if (day) {
    const found = sessions.filter((s) => s.activity.startLocal?.startsWith(day));
    if (found.length === 0) console.log(`\nno strength session on ${day}`);
    for (const s of found) {
      console.log(`\nsession ${s.activity.id} on ${day}, working sets (weight x reps = volume):`);
      let total = 0;
      for (const set of s.sets.filter(isWorking)) {
        total += setVolume(set);
        const name = isUnlabelled(set.exerciseKey) ? "Unlabelled" : displayName(set.exerciseKey!);
        console.log(`  ${name.padEnd(22)} ${set.weightKg === null ? "no weight" : `${fmtKg(set.weightKg)} kg`} x ${set.reps ?? "no reps"} = ${setVolume(set)} kg`);
      }
      console.log(`  session total: ${total} kg = ${(total / 1000).toFixed(2)} t`);
    }
  }
} catch (e) {
  console.error(e instanceof GarminAuthError ? `${e.name}: ${e.message}` : e instanceof Error ? e.message : "failed");
  if (e instanceof Blocked && e.diagnostic) console.error(`Diagnostic (safe to paste into the PR):\n${formatDiagnostic(e.diagnostic)}`);
  process.exitCode = 1;
}
