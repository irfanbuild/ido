# iDo

**Beyond the numbers. Your Garmin data, decoded.**

For Garmin users who train for strength: iDo reads your training programme next to sleep, Body Battery and recovery, against your own usual range, and says what today means. It answers three questions: is my body ready, what should I do about it, and am I getting stronger. Your own usual range, not a population average, and the reason one tap down.

Free and open source (MIT). No iDo account, no iDo server that stores your data, no ads, no tracking cookies. Not affiliated with Garmin.

- **Today:** one verdict (all clear, mostly steady or recovery low) from HRV, resting heart rate, sleep, Body Battery and stress, each against your typical range, plus Today's Focus.
- **Detail:** any signal over a day, a week, 4 weeks or 3 months, with your usual band and what it came with in your own history.
- **Progress:** weekly strength volume, each lift's best set and trend, PRs, a weekly streak and five badges.

iDo describes patterns in your own data. It never claims a cause and it is not medical advice.

## Two ways to use it

### On the web: [getido.app](https://getido.app)

Open getido.app and add it to your home screen. It opens full screen like an app, with nothing to download from a store.

- **Android, Chrome:** tap Install, or the menu, then Install app.
- **iPhone and iPad:** in Safari, tap Share, then Add to Home Screen. iDo's Install button shows the steps.
- **Desktop Chrome or Edge:** the install icon in the address bar, or iDo's Install button.
- **Desktop Firefox and Safari:** use it in a tab.

You can also use it without installing: "Or use it in the browser" on the landing page.

### In your AI assistant: `npx getido-mcp`

[`getido-mcp`](packages/getido-mcp/README.md) runs on your own computer and gives Claude Code, Codex or any MCP client iDo's reading of your data, in words: today's verdict, a signal over time, your strength progress.

```
npx -y getido-mcp@0 login                     # sign in once, fetches your last 90 days
claude mcp add ido -- npx -y getido-mcp@0     # Claude Code
codex mcp add ido -- npx -y getido-mcp@0      # Codex
```

Then ask "How am I today?" or "Am I getting stronger?". `npx getido-mcp dashboard` opens the same web app on localhost. Needs Node 20 or later. On npm: [getido-mcp](https://www.npmjs.com/package/getido-mcp).

## Your data

- **It stays with you.** Tokens and your cached data live on your device: the browser's own storage for getido.app, a folder in your user profile for `getido-mcp`. iDo has no server that stores anything.
- **Two ways to sign in.**
  - **Garmin sign-in** (email, password, a code if Garmin asks). This is the route Garmin's own mobile app uses. Garmin has not approved it for third parties and can refuse it. Your password goes to Garmin and is never saved.
  - **Personal API key**, Garmin's official route: create one in Garmin Connect on the web (Settings, Personal API) and paste it. A key gives no Training Readiness and no strength sets, so Progress shows sessions only. The key route is new: if it fails for you, please open an issue.
- **On the web, Garmin calls go through a relay.** A browser cannot talk to Garmin directly, so getido.app passes its Garmin calls through a small [Cloudflare Worker](relay/README.md) that keeps no logs and no copies. It does see what passes through it, including your password during sign-in. The code is here, and you can [run your own](relay/README.md#deploy-your-own). `getido-mcp` does not use this hosted relay: it signs in from your own machine, and its dashboard runs its own relay there.
- **Analytics:** getido.app counts page views with Cloudflare Web Analytics (cookie-free). The apps send no telemetry.

| | Garmin sign-in | Personal API key |
|---|---|---|
| Today, detail screens, sleep, HRV, Body Battery, stress | Yes | Yes |
| Training Readiness | Yes | No |
| Strength volume, lifts and PRs | Yes | No |
| Session count, weekly streak, three of the five badges | Yes | Yes |

## Build from source

Node 24.11 or later and pnpm 12.26.

```
pnpm install --frozen-lockfile
EXPO_PUBLIC_DEMO=1 npx expo start --web    # made-up data, no Garmin account needed
npx expo start --web --port 8787           # real sign-in through iDo's relay
npx expo export --platform web             # the web app in dist/
pnpm typecheck && pnpm test                # what CI runs
```

`EXPO_PUBLIC_RELAY_URL` points a build at your own relay. How the app fits together (sign-in, data and cache, the web build, the landing gate, the service worker): [docs/architecture.md](docs/architecture.md).

| Path | What |
|---|---|
| `src/`, `app/` | The app (Expo React Native; the web build is getido.app) |
| `src/garmin/` | Garmin sign-in and data ([auth](src/garmin/auth/README.md), [data](src/garmin/data/README.md)) |
| `src/relay/`, `relay/` | The relay for the web app |
| `packages/getido-mcp/` | The MCP server and local dashboard |
| `public/` | Web app shell, install manifest, service worker, landing page |
| `docs/` | Architecture, and the rules behind Today and Progress |
| `ci/`, `packages/gates/` | CI checks |

## Contributing and security

Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). To report a vulnerability, use private reporting as described in [SECURITY.md](SECURITY.md), not a public issue.

## Licence

MIT, see [LICENSE](LICENSE).

iDo is an independent project, not affiliated with, endorsed by or sponsored by Garmin. Garmin, Garmin Connect and Body Battery are trademarks of Garmin Ltd. or its subsidiaries.
