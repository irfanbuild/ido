# getido-mcp

iDo for your AI assistant: your Garmin data, **interpreted**. `getido-mcp` runs on your own computer and gives Claude Code, Codex or any MCP client iDo's reading of your Garmin data: today's verdict, each signal against your own usual range, what it came with, and your strength progress. Not a dump of raw numbers.

It brings [iDo](https://getido.app), the web app, to your AI assistant. Free, MIT, open source: [github.com/irfanbuild/ido](https://github.com/irfanbuild/ido). Not affiliated with Garmin.

## Privacy

- It runs on your machine. There is no iDo server and no account. The only network calls are to Garmin (`sso.garmin.com`, `diauth.garmin.com`, `connectapi.garmin.com` and, with a Personal API key, `personal.connectapi.garmin.com`). No telemetry, no analytics.
- Your Garmin **password** is typed into your terminal, sent to Garmin and forgotten. It is never saved or logged.
- What is saved, in `~/.config/getido/` (or `$XDG_CONFIG_HOME/getido`, `%APPDATA%\getido` on Windows, or `$IDO_CONFIG_DIR`), readable only by you on macOS and Linux (files mode 0600 in a folder set to 0700; iDo refuses a folder that belongs to someone else and that others can write to, and never changes the permissions of a folder that holds other files: point `IDO_CONFIG_DIR` at a folder of its own, and not at a network or synced drive, whose locking is not reliable). On Windows they sit in your user profile and follow its permissions:
  - `tokens.json`: the sign-in tokens Garmin gives back (or your Personal API key, with `login --key`). Treat it like a password: it lets this program read your Garmin data until you run `getido-mcp logout` or change your Garmin password.
  - `cache.json`: your last 90 days (daily summaries, activities, strength sets), so the tools answer without calling Garmin.
- Your assistant sees what the tools return: iDo's readings, in words. Whatever your assistant's provider does with its conversation is up to them; read your client's privacy terms.
- The source is public, so anyone can check this. `getido-mcp logout` deletes both files.

## Install

Sign in once, in a terminal (this also fetches your first 90 days, which takes a few minutes):

```
npx -y getido-mcp@0 login
```

Then add it to your assistant:

```
claude mcp add ido -- npx -y getido-mcp@0    # Claude Code
codex mcp add ido -- npx -y getido-mcp@0     # Codex
```

Any other MCP client: a stdio server, command `npx`, args `-y getido-mcp@0`. The `@0` keeps you on version 0.x, so a future breaking release never lands in your assistant unasked; drop it to follow the latest.

Then ask: "How am I today?", "Is my sleep trending down?", "Am I getting stronger?".

Needs Node 20 or later.

## Sign in

```
npx getido-mcp login            # email, password (hidden), a code if Garmin asks
npx getido-mcp login --key      # a Personal API key instead
```

The password route is the unofficial one Garmin's own mobile app uses: Garmin has not approved it for third parties and can refuse it (see Troubleshooting). A **Personal API key** is Garmin's official route: create one in Garmin Connect on the web (Settings, Personal API), paste it, done. A key has no Training Readiness and no strength sets, so `progress` stays empty with it.

`npx getido-mcp logout` deletes the saved tokens and data. It does not end Garmin's own sessions: to revoke access, change your Garmin password, or delete the key in Garmin Connect.

## Tools

| Tool | What it gives your assistant |
|---|---|
| `today` | The verdict (all clear, mostly steady, recovery low), each signal (HRV, resting heart rate, sleep, Body Battery, stress) against your own usual range, what came with it (sleep score, steps, Training Readiness, activities) and Today's Focus. |
| `signal` | One metric (`sleep`, `hrv`, `resting_heart_rate`, `body_battery`, `stress`, `steps`, `training_readiness`) over a `day`, `week`, `4_weeks` or `3_months`: the usual band, the average against it, what changed against the period before, and what it came with in your own history. |
| `progress` | Strength: is weekly volume up, steady or down, each lift's best set and trend (PRs), the weekly streak and the five badges. `range`: `month` or `quarter`. |
| `sync` | Fetch new days from Garmin. The first one takes a few minutes: the tool waits 25 seconds, then it carries on in the background. |
| `status` | Signed in or not, days held, when the last sync was, whether one is running. |

Reads never call Garmin; only `sync` does. The wording is the app's own (the same sentences as Today and the signal screens, see [docs/today.md](https://github.com/irfanbuild/ido/blob/main/docs/today.md)), and what it says is "usual", "typical range" and "what it came with": patterns in your own data, never a cause, never medical advice.

### Sample output

`today`, from made-up data:

```
iDo reading for Sun 27 Dec

Mostly steady today. 1 of 5 signals is off your usual.
Verdict: mostly steady.

Signals, each against your own usual (the 14 days before):
- HRV: 40 ms. 2 ms below your typical range (42–50). A short night, stress or a hard session often does this.
- Resting heart rate: 56 bpm. Within your typical range (52–60).
- Sleep: 7h 10m. Within your typical range (6h 36m–7h 54m).
- Body Battery: 85 peak yesterday. Within your typical range (77–93). Today's is still building.
- Stress: 30 avg yesterday. Within your typical range (24–36). Today's is still building.

What came with it
- Asleep 11:05 pm to 6:30 am.
- Sleep score 83: Within typical.
- Garmin's 7-day HRV status: Unbalanced.
- Steps 4,300: 3,900 below your 14-day average (8,200).

Today's Focus
- A normal session is fine.
- Leave a little in the tank.
- Aim for bed by 11 pm.

Last synced just now.
```

## Dashboard

```
npx getido-mcp dashboard           # http://127.0.0.1:47821
npx getido-mcp dashboard --port 5000 --no-open
```

The same iDo web app as getido.app, served from your own machine, with a local relay so the Garmin sign-in in the browser comes from your own address (a browser cannot call Garmin by itself). It listens on `127.0.0.1` only, refuses any request whose `Host` is not its own address, and its relay answers only its own origin and only the calls iDo makes. To run it beside the MCP server, start the server with `--dashboard`: `claude mcp add ido -- npx -y getido-mcp@0 --dashboard`; the address is printed to the server's log.

The dashboard keeps **its own** sign-in and data, in your browser's storage for `127.0.0.1:47821`, separate from the files the assistant uses above. Sign in in both if you want both; the dashboard's "Delete my data" and `getido-mcp logout` each clear only their own side. (The assistant's cache and the browser's are different formats; sharing one is possible later and not built.) Use the same `--port` each time, or the browser treats it as a new site and asks you to sign in again.

**Shared machines.** A port on `127.0.0.1` is open to every user of the computer. While the dashboard is off, another local user could start something on `127.0.0.1:47821` and show you a page that looks like iDo's sign-in. On a machine you share, pick a private `--port` of your own (and use it every time), or do not use the dashboard: the terminal `login` and the MCP tools never open a port.

## Several assistants at once

Claude Code and Codex (or two sessions) can each run their own server on the same files. They take turns safely: one sync runs at a time across all of them (the others say "a sync is running in another process" and pick up its days afterwards), a refreshed Garmin token is shared instead of being spent twice, a save never overwrites a newer file with an older one, and `logout` in a terminal stays done: a server that is still running does not bring the files back.

## Commands

```
getido-mcp                     run the MCP server on stdio (your assistant starts this)
getido-mcp --dashboard         the same, plus the local dashboard
getido-mcp login [--key]       sign in from this computer; --no-sync skips the first fetch
getido-mcp sync                fetch new days now
getido-mcp status              who is signed in and how fresh the data is
getido-mcp dashboard           the web app on http://127.0.0.1:47821 (--port N, --no-open)
getido-mcp logout              delete the saved sign-in and data
```

## Troubleshooting

- **"Garmin is not available through this app right now", or a diagnostic mentioning `cloudflare`.** Garmin's sign-in sits behind Cloudflare, which refuses many clients that are not a browser or Garmin's own app, and a Node program's TLS handshake can be one of them. It is not your password. Try `login --key`, which uses Garmin's official Personal API route. Do not retry in a loop: repeated failed sign-ins can lock an account out for a day or two. If it keeps happening, open an issue and paste the diagnostic block (it holds no password, token or email).
- **"Garmin says there were too many attempts."** Wait, then try once.
- **Garmin asks for a code.** Type the code from your email, SMS or authenticator app when the terminal asks.
- **"Not signed in" from the assistant.** Run `npx getido-mcp login` in a terminal. An assistant cannot type your password, and should not.
- **The first sync is slow.** 90 days is about 400 requests, paced at two a second so Garmin is not hammered. `status` shows how far it is. It carries on in the background and picks up where it stopped if interrupted.
- **`today` says "Not enough history yet".** iDo needs about a week of data to learn your usual range.
- **Numbers look a day old.** Call `sync`. Garmin finishes last night's sleep and HRV late, so iDo re-reads the last two days each time.
- **"Port 47821 is in use".** Another dashboard is running (or something else has the port). Pick another with `--port`.
- **Nothing happens when run by hand.** Running `npx getido-mcp` in a terminal prints help: the server is meant to be started by an MCP client.
- **Windows.** Supported in the same way; the files are in `%APPDATA%\getido`, and file permissions follow Windows' own rules.

## Publishing (for the maintainer)

Turn on two-factor authentication for the npm account (publishing and login, not just login). Publish with provenance, from CI, so the package is tied to this repository and commit: `npm publish --provenance --access public` in a GitHub Actions job with `id-token: write` (npm needs a trusted publisher or a token for that job). Locally, publish with 2FA on: `pnpm --filter getido-mcp build`, then `cd packages/getido-mcp && npm publish` and enter the one-time code. `prepublishOnly` refuses to publish without the build output.

## Build and test (from the repo)

```
pnpm install
pnpm --filter getido-mcp test        # unit, relay, login and a stdio protocol smoke test
pnpm --filter getido-mcp build       # dist/cli.mjs and dist/web (runs `expo export`, about two minutes)
cd packages/getido-mcp && npm pack --dry-run
```

The CLI is one bundled file: the app's own pure TypeScript (`src/today`, `src/strength`, `src/streaks`, `src/garmin`, `src/cache`, `src/relay`) and the MCP SDK are inlined, so the published package has no dependencies. Third-party licences are in [THIRD-PARTY.md](THIRD-PARTY.md).

## Licence

MIT, see [LICENSE](LICENSE).
