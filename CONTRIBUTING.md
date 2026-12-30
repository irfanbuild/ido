# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Issues

Say what you expected, what happened, and where: getido.app (which browser) or `getido-mcp` (which MCP client), and whether you signed in with Garmin sign-in or a Personal API key. Never paste a password, a token, a Personal API key or the contents of `~/.config/getido/`. Security problems go through [SECURITY.md](SECURITY.md), not an issue.

## Pull requests

Open an issue first for anything bigger than a small fix, so we can agree the change before you build it.

Before you push, on Node 24.11 or later with pnpm 12.26:

```
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
```

CI runs three required checks: `build` (typecheck and tests), `security` (Semgrep) and `policy`. For a first-time contributor, `build` and `security` run once a maintainer approves them. `policy` checks the PR body:

- **Intent.** A line `Intent: trivial <why>` for a small fix (at most 3 files and 50 changed lines). Anything larger adds an intent file, a copy of [docs/intents/TEMPLATE.md](docs/intents/TEMPLATE.md) filled in, and names it: `Intent: docs/intents/<number>-<slug>.md`.
- **Docs.** [DOCMAP](DOCMAP) maps code to the doc that describes it. If you change mapped code, update its doc in the same PR.
- **Protected paths.** Changes to files listed in [PROTECTED](PROTECTED) (sign-in, CI, dependencies, build and release config) need the maintainer's approval line on your exact head commit. Expect a closer review there.

The PR template has the details. [ci/README.md](ci/README.md) explains every check.

## House rules

- **Words.** iDo describes patterns in your own data: "usual", "typical range", "what it came with". Never a cause, never medical advice, never a made-up score.
- **Privacy.** No new network calls, analytics or telemetry. The Garmin hosts and calls the app and the relay may use are on allowlists (`src/garmin/auth/`, `src/relay/`); changing them is a protected change.
- **Dependencies.** Few, and at least 7 days old (enforced by `pnpm-workspace.yaml`). Say why in the PR.
- **Tests.** New behaviour comes with tests; screens get a screenshot in the PR.

## Licence

By contributing, you agree that your contribution is licensed under the [MIT licence](LICENSE).
