// Live check, run by the owner on a laptop (see src/garmin/auth/README.md). Signs in (or restores),
// then prints the display name and one day's step count. Tokens go to ~/.ido-dev/tokens.json.
// On a refusal it prints the Blocked diagnostic: step, host, status, kind and a scrubbed excerpt.
import { randomBytes } from "node:crypto";
import { Blocked, createGarminAuth, formatDiagnostic, GarminAuthError, ManualCookieJar, NotSignedIn } from "../src/garmin/auth/index.ts";
import { localDateOf } from "../src/garmin/data/dates.ts";
import { FileTokenStore } from "./fileTokenStore.ts";
import { askCredentials, createPrompter, PromptCancelled } from "./prompt.ts";

const i = process.argv.indexOf("--date");
const date = i > 0 ? (process.argv[i + 1] ?? "") : localDateOf(Date.now());
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { console.error("usage: pnpm garmin:live-check --date YYYY-MM-DD"); process.exit(2); }

const { ask } = createPrompter(process.stdin, process.stdout);
const store = new FileTokenStore(process.env.IDO_TOKEN_FILE);
const auth = createGarminAuth({
  fetch: (url, init) => fetch(url, init), store, cookies: new ManualCookieJar(),
  randomBytes: (n) => new Uint8Array(randomBytes(n)), now: () => Date.now(),
});

try {
  const started = Date.now();
  let how = "restored from stored tokens";
  let session = await auth.restore().catch((e: unknown) => { if (e instanceof NotSignedIn) return null; throw e; });
  if (!session) {
    how = "full sign-in";
    const credentials = await askCredentials(ask, (s) => console.error(s));
    if (!credentials) { console.error("No username or password given. Nothing was sent to Garmin."); process.exit(2); }
    console.log("Signing in. There is a pause of a few seconds between loading the form and posting it.");
    session = await auth.login(credentials, () => ask("Garmin verification code: "));
  }
  console.log(`${how}: display name ${session.displayName} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  const res = await auth.authedFetch(`/usersummary-service/usersummary/daily/${encodeURIComponent(session.displayName)}?calendarDate=${date}`);
  if (!res.ok) throw new Error(`daily summary answered HTTP ${res.status}`);
  console.log(`${date}: ${((await res.json()) as { totalSteps?: number }).totalSteps ?? "no step count"} steps`);
} catch (e) {
  if (e instanceof PromptCancelled) { console.error("Cancelled. Nothing more was sent to Garmin."); process.exit(130); }
  console.error(e instanceof GarminAuthError ? `${e.name}: ${e.message}` : e instanceof Error ? e.message : "failed");
  if (e instanceof Blocked && e.diagnostic) console.error(`Diagnostic (safe to paste into the PR):\n${formatDiagnostic(e.diagnostic)}`);
  process.exitCode = 1;
}
