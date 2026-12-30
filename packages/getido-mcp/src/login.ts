// `getido-mcp login`: sign in to Garmin from this computer, in the terminal. Email, password (typing hidden) and a
// code if Garmin asks, or `--key` for a Personal API key. The password lives in memory for the length of the call
// and is never written; what is saved is the sign-in tokens (or the key), in tokens.json, readable only by you.
import { Blocked, formatDiagnostic, GarminAuthError } from "../../../src/garmin/auth/index.ts";
import { describeError } from "../../../src/screens/login/messages.ts";
import { askCredentials, PromptCancelled } from "../../../scripts/prompt.ts";
import { PRIVATE_NOTE } from "./views.ts";
import type { Runtime } from "./runtime.ts";
import type { Syncer } from "./syncer.ts";

export interface Terminal {
  ask(prompt: string, o?: { hidden?: boolean }): Promise<string>;
  say(line: string): void;
}

export const INTRO_PASSWORD = [
  "iDo signs in to Garmin from this computer. Your password goes to Garmin only: iDo does not save it, log it or send it anywhere else.",
  "What iDo saves is the sign-in token Garmin gives back, in {file} ({private}). Treat it like a password: it lets this program read your Garmin data until you run `getido-mcp logout` or change your Garmin password.",
  "This uses the same unofficial route as Garmin's mobile app, which Garmin has not approved and can refuse. If it does, try `getido-mcp login --key`.",
];
export const INTRO_KEY = [
  "iDo will use a Garmin Personal API key. Create one in Garmin Connect on the web: Settings, then Personal API (https://connect.garmin.com/app/settings/personalApiToken).",
  "The key goes to Garmin only. iDo saves it, and the short-lived token it gets back, in {file} ({private}), because a key has no refresh token. Delete the key at Garmin to revoke it.",
  "A key has no Training Readiness and no strength sets, so Progress stays empty.",
];

export async function runLogin(rt: Runtime, term: Terminal, syncer: Syncer, o: { key: boolean; sync: boolean }): Promise<number> {
  const file = rt.state.path;
  for (const line of o.key ? INTRO_KEY : INTRO_PASSWORD) term.say(line.replace("{file}", file).replace("{private}", PRIVATE_NOTE));
  term.say("");
  try {
    let who: { displayName: string };
    if (o.key) {
      let key = "";
      for (let i = 0; i < 3 && key === ""; i++) {
        key = (await term.ask("Garmin Personal API key (typing is hidden): ", { hidden: true })).trim();
        if (key === "") term.say("The key is empty. Paste it and press Enter.");
      }
      if (key === "") { term.say("No key given. Nothing was sent to Garmin."); return 2; }
      who = await rt.auth.connectKey(key);
    } else {
      const credentials = await askCredentials(term.ask, term.say);
      if (!credentials) { term.say("No username or password given. Nothing was sent to Garmin."); return 2; }
      term.say("Signing in. There is a pause of a few seconds between loading Garmin's form and sending it.");
      who = await rt.auth.login(credentials, () => term.ask("Garmin verification code: "));
    }
    term.say(`Signed in as ${who.displayName}.`);
  } catch (e) {
    return fail(e, term, o.key);
  }

  if (o.sync) {
    term.say("Fetching your last 90 days. The first sync takes a few minutes (Garmin is asked for one thing at a time). You can leave this open; it picks up where it stopped if you interrupt it.");
    const poll = setInterval(() => { void syncer.progress().then((p) => term.say(`  ${p.done} of ${p.total} days`)); }, 10_000);
    poll.unref?.();
    const outcome = await syncer.start().finally(() => clearInterval(poll));
    if (!outcome.ok) {
      term.say(`The sync did not finish. ${outcome.message} Run \`getido-mcp sync\` to carry on.`);
      return 1;
    }
    const counts = await rt.cache.counts();
    term.say(`Done: ${counts.days} days${counts.last ? ` up to ${counts.last}` : ""}.`);
  }
  term.say("");
  term.say("Next: add it to your assistant.");
  term.say("  claude mcp add ido -- npx -y getido-mcp@0");
  term.say("  codex mcp add ido -- npx -y getido-mcp@0");
  return 0;
}

function fail(e: unknown, term: Terminal, key: boolean): number {
  if (e instanceof PromptCancelled) { term.say("Cancelled. Nothing more was sent to Garmin."); return 130; }
  term.say(e instanceof GarminAuthError || e instanceof Error ? describeError(e) : "Something went wrong. Try again later.");
  if (e instanceof Blocked && e.diagnostic) {
    term.say(`Diagnostic (safe to paste into an issue):\n${formatDiagnostic(e.diagnostic)}`);
    if (!key) term.say("Garmin refuses some sign-ins that do not come from its own app or a browser. A Personal API key does not go through that: `getido-mcp login --key`.");
  }
  return 1;
}
