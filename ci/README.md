# CI gates

Every PR to `irfanbuild/ido` runs three jobs, one per category, on **GitHub-hosted runners** (`runs-on: ubuntu-24.04`, free for a public repo). There is no self-hosted runner: a pull request from a fork must never run on a machine the project owns. The gates, the checker and the rules come from Hexaship, at a pinned commit (see [Where the checker comes from](#where-the-checker-comes-from)).

| Job (required check) | Workflow, trigger | What it runs |
|---|---|---|
| `build` | `gates.yml`, `pull_request` | one `pnpm install` (pnpm store cached with `actions/cache`, keyed on the lockfile hash), then typecheck and `pnpm test` at the same time in one step that fails if either fails (both logs printed in full), then the workflow token check |
| `security` | `gates.yml`, `pull_request` | Semgrep in two passes. A step lists the PR's files; when every one is under `docs/` or is a `*.md` file and none is on a protected path (root or nested: `.github`, `ci`, `packages/gates`, `metrics`, `plugins`, `android`, `ios`, `__mocks__`, `node_modules`, `auth`, `login`, `permissions`, `migrations`, `secrets`, reviewer prompts), the Semgrep steps are skipped. The job still reports, so the required check is never missing |
| `policy` | `policy.yml`, `pull_request_target` | intent check, docs gate and protected paths as three steps, each with `if: !cancelled()` so one run reports every failure. Default-branch code only |

`policy` is a separate workflow from `gates.yml` on purpose: it runs under `pull_request_target` and must stay apart from jobs that run PR code.

**Not here: `metrics-check`.** Hexaship runs a metrics check with its numbers tool. ido has no `metrics/` folder and no numbers tool, so there is no such step. `metrics/**` and `tools/numbers/**` are still in `PROTECTED`, so the day either is added it already needs the owner's approval; add the step to `policy` in that same PR.

Run everything locally on Node 24 before pushing:

```bash
nvm use 24
pnpm install --frozen-lockfile --ignore-pnpmfile --ignore-scripts
pnpm typecheck
pnpm test
node packages/gates/src/cli.ts workflow-permissions
uvx semgrep==1.188.0 scan --config p/default --config p/typescript --config p/secrets --metrics off --disable-version-check --error --disable-nosem --max-target-bytes 0 --exclude-rule javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp --exclude /pnpm-lock.yaml .
uvx semgrep==1.188.0 scan --config r/javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp --metrics off --disable-version-check --error --disable-nosem --max-target-bytes 0 --exclude /pnpm-lock.yaml --exclude packages/gates/src/protected.ts --exclude ci/checks/glob.ts .
```

## Test runner

`pnpm test` runs `jest` with `jest.config.js`: a `node` project (ts-jest, `Buffer` removed, the Garmin, cache, session and script suites) and an `app` project (the `jest-expo` preset, screens and the demo check). `pnpm demo:check` runs only the demo check. Reviewers also run `npx expo export --platform android`, which bundles the app without a device. Expo needs `node-linker=hoisted` in `.npmrc`.

## Gate rules

- No `paths:` filters on the triggers, and both jobs in `gates.yml` always run and report (Semgrep skips by step, not by job). A workflow or job that does not start leaves a required check missing, which is not the same as green.
- Semgrep 1.188.0 (installed with `pipx`) uses the registry packs `p/default`, `p/typescript`, `p/secrets` with `--error`: any finding fails, and so does a failed rule download. `--disable-nosem` means a `// nosemgrep` comment silences nothing. Two passes over the whole repo (skipped on docs-only PRs, see above), both must be clean: (a) every rule except `detect-non-literal-regexp`; (b) only that rule, skipping exactly `packages/gates/src/protected.ts` and `ci/checks/glob.ts` (they build a `RegExp` from globs in the base branch's `PROTECTED` and `DOCMAP`, never from the PR). Both use `--max-target-bytes 0`, so no file is skipped for size. The root `.semgrepignore` replaces Semgrep's built-in ignore list so `test/` folders are scanned; it is empty on purpose and protected in any folder. `/pnpm-lock.yaml` is excluded at the root only.
- Actions are pinned to full commit SHAs (`actions/checkout` v7.0.1, `actions/setup-node` v7.1.0); Node 24, pnpm 12.26.0 and Semgrep 1.188.0 are pinned. `setup-node` caching is off. The one cache is the pnpm store in `build`: a `pull_request` run reads and writes caches scoped to its own PR ref and the base branch's, so a PR cannot plant a cache another PR or `main` reads, and nothing in the store runs (scripts off, lockfile hashes verified).
- Installs run with `--frozen-lockfile --ignore-pnpmfile --ignore-scripts`, and `gates.yml` sets `pnpm_config_verify_deps_before_run=false`, `pnpm_config_ignore_pnpmfile=true` and `pnpm_config_ignore_scripts=true`, so a pnpmfile is never loaded and no install script runs (tested).
- Every workflow has a top-level `permissions: contents: read` (`policy.yml` adds `pull-requests: read`). `packages/gates/src/permissions.ts` fails any workflow that asks for a write scope; it runs in `build` (advisory, the PR's own copy) and inside `policy` on the head's workflow files (default-branch code, the one that counts).
- Dependencies: `pnpm-workspace.yaml` sets `minimumReleaseAge: 10080` (every version at least 7 days old), `blockExoticSubdeps: true` (no git or tarball sources underneath) and `trustPolicy: no-downgrade`. No exemptions; add one only for an exact version with a reason. `allowBuilds` lets `esbuild` run its build script and declines `@parcel/watcher`'s (prebuilt binaries ship with it); pnpm 12 fails an install that leaves a build script undecided, which broke the first EAS build on 25-12-2026.

## Protected paths

`PROTECTED` lists `<glob> @<github-login>`, one named human per rule. A PR that changes (or renames away from) a protected path needs, in its body, a line

```
Approved-by: @irfanbuild <head-sha>
```

where `<head-sha>` is the full 40-character SHA of the PR head commit the owner approved. A prefix is rejected, and a new push needs a new line. Only the owner writes it.

The check fails when a protected path changed without a current-head approval; when a rule has no owner, or the owner is a placeholder, an automation account or not a real GitHub user (looked up live, fails closed); when the rules for `PROTECTED`, `.github/workflows/**`, `ci/**` or `packages/gates/**` are missing; when a workflow at the PR head asks for a write token; or when the file list is incomplete (over 3000 files).

What ido protects, in `PROTECTED`:

- **Everything Hexaship protects:** the pipeline (`PROTECTED`, `DOCMAP`, `.github/**`, `ci/**`, `packages/gates/**`, `pnpm-workspace.yaml`, `**/.semgrepignore`); every config file the gates or the test runner load (`**/package.json`, `pnpm-lock.yaml`, `.npmrc`, `.pnpmfile*`, `tsconfig*.json`, vitest and vite config, PostCSS, Babel, Tailwind, `.env*`, `.nvmrc`, `.node-version`, tracked `node_modules`); `metrics/**`; sign-in and access (`**/auth/**`, `**/login/**`, `**/permissions/**`); database schema (`**/migrations/**` and friends); secrets (`**/secrets/**`, `*.pem`, `*.key`); the reviewer's prompts.
- **Expo and React Native test and build config:** `jest.config.*`, `jest.setup.*` (jest-expo is the usual runner and loads both inside `pnpm test`), `metro.config.*` (runs code at bundle time).
- **App signing and release config:** `eas.json`, `app.json`, `app.config.*`, `credentials.json`, `store.config.json`, `android/app/build.gradle(.kts)`, `android/gradle.properties`, the Android manifest, iOS `Info.plist` and `*.entitlements`, and signing material anywhere (`*.keystore`, `*.jks`, `*.p8`, `*.p12`, `*.mobileprovision`). A glob protects a whole file, not a field: every change to `app.json` or `app.config.*` needs approval, not only the release fields (package id, version, permissions, update channel).
- **Firebase:** `google-services.json`, `GoogleService-Info.plist`, `firebase.json`, `.firebaserc`, and the security rules `firestore.rules`, `storage.rules`, `database.rules.json`, plus `firestore.indexes.json`.
- **The web relay:** `src/relay/**` and `relay/**`, which hold the Garmin hosts and calls the relay passes.
- **More secrets:** `service-account*.json`. `.gitignore` also keeps keystores, Apple keys and local EAS credentials out of git.

Tests check all of this against the real file: `packages/gates/test/protected.test.ts` (Hexaship's, including a walk of the repo that fails if any config file is not covered) and `packages/gates/test/ido-protected.test.ts` (the Expo and Firebase rules, and that ordinary app code under `src/` and `app/` is not protected).

Limits, same as Hexaship: test files are PR code, so a PR that changes tests or source needs a human to read the diff whatever `build` says. The approval line is typed text from the owner's GitHub account, and automation may run on that account: a speed bump, not separation of duties. A maintainer merges after review; automation never merges.

## Intent and docs gates

- **intent-check:** the PR body needs `Intent: docs/intents/<ticket>-<slug>.md`, and that file must exist at the head with every section of `docs/intents/TEMPLATE.md` filled in (Problem and Outcome at least 8 words). A small fix (at most 3 files and 50 changed lines) can use `Intent: trivial <one line why>` instead. Lines inside HTML comments do not count.
- **docs-gate:** `DOCMAP` maps globs to docs. A PR that changes a mapped file must change one of its docs (an intent file does not count, nor a whitespace-only edit or a pure rename), or carry `Docs-unchanged: <head-sha> <reason>` in the body. ido's map: the pipeline (`packages/gates`, `ci`, `.github`, the intent template, `pnpm-workspace.yaml`) points at this file; app code and release config (`src`, `app`, `android`, `ios`, `app.json`, `app.config.*`, `eas.json`, Firebase config and rules, any other package) point at `docs/architecture.md`. When an area gets its own README (`src/garmin/auth/README.md`, for example), add a rule for it above `src/**`; `DOCMAP` is protected and read from the base branch, so the new rule applies from the PR after it merges.

## Why pull_request_target

`policy` runs on `pull_request_target`: GitHub takes that workflow file and the checker from the default branch, so a PR cannot edit the check to pass itself. It checks out the default branch, never the PR head, and reads the PR, its files and the head's workflow files through the API. Do not add a checkout of the PR head to it.

So `policy` only exists for PRs once it is on `main`. The PR that introduced it still showed the old `protected-paths`, `intent-check` and `docs-gate` from `main`, and no `policy`.

## Where the checker comes from

`packages/gates` (protected-paths, workflow permissions, aggregate) and `ci/checks` (intent and docs) are **vendored** from Hexaship's private repository at commit `81e22e224415586aace77e5199446bf7835ed325` (main, 05-12-2026; that history is not public), with their tests. The PR template and `docs/intents/TEMPLATE.md` come from the same commit.

The vendored code and Hexaship have the same author; here it is under this repo's MIT licence.

Why vendor, not depend:

- **It keeps the checker on ido's default branch.** The `pull_request_target` workflows run whatever is on ido's `main`. With the code in this repo, the checker that runs is exactly the one reviewed and merged here, and changing it is a protected change (`packages/gates/**`, `ci/**`).
- **No cross-repo secret.** The checker is in this repo, so CI needs no token for another repo, no submodule and no `github:` dependency. ido keeps no Actions secrets.
- **No silent drift.** A floating reference to Hexaship's `main` would change ido's gates without an ido PR. A pinned reference needs the same deliberate update as a vendor copy, with more moving parts.

The cost is that fixes in Hexaship do not arrive by themselves; updating is a protected PR (below).

Local changes against the pinned commit (the gate source files are byte-identical except for the map rename below):

- `packages/gates/package.json`, `ci/checks/package.json`: package names `@ido/gates`, `@ido/checks` (the `protected-paths` install filters on the name) and the description.
- `packages/gates/test/ido-protected.test.ts`: new, ido's Expo and Firebase rules.
- `ci/checks/test/cli.test.ts`: uses `ci/checks/test/fixtures/sample-intent.md` as the fixture intent.
- `ci/checks/test/intent.test.ts`: checks every intent in the repo, and there may be none.
- `packages/gates/test/protected.test.ts`: the install-flags test expects more than 1 `pnpm install` line across the workflows (build and policy), not more than 2.
- `packages/gates/test/*.test.ts`: example logins are `irfanbuild` and `octocat`.
- `ci/checks/test/docs.test.ts`: the "this repo's DOCMAP" area tests describe ido's map.
- The docs map is `DOCMAP`, not Hexaship's `DOCS` (26-12-2026): `DOCS` clashed with `docs/` on case-insensitive file systems. `ci/checks/cli.ts` reads `DOCMAP` by default (the `DOCS_FILE` override keeps its name); `docs.ts`, `glob.ts`, the workflows and the PR template name the new file in comments and messages. Hexaship has the same clash.
- Workflows: `gates.yml` (`build`, `security`) and `policy.yml` follow Hexaship's layout without Hexaship's metrics step, its runner tests and its Docker notice; `policy` filters its install on `@ido/gates`; the docs-only list adds iDo's native, plugin and mock folders; comments name ido. Pins and permissions are otherwise the same.

To update: copy `packages/gates` and `ci/checks` from a newer Hexaship gate release, re-apply the changes above, run the local commands at the top, change the SHA here, and open a PR with the owner's approval line.

## Residual risk

- **PR code runs on GitHub's VMs with the job token** (read-only). The repo has no Actions secrets; keep it that way, or put secrets only in workflows that never run PR code. Release builds (EAS) and Firebase deploys must not run from a PR workflow.
- **Write tokens are detected, not prevented** until branch protection is on.
- **Third-party code in the gates:** the two actions (SHA-pinned), pnpm, the npm dependencies (lockfile, 7-day release age, no exotic sources) and Semgrep with its registry rules.
- **Availability:** if GitHub-hosted runners do not start, the required checks stay missing and PRs cannot pass. That fails closed, by design.
- **Fork pull requests:** workflows from a first-time contributor run only after a maintainer approves them (repository setting), and `gates.yml` runs with a read-only token and no secrets.

## Rules on main

`main` is protected by a repository ruleset, set in the repository settings (the API calls are in the maintainer's notes, not here): no deletion, no force push, changes through a pull request only, and the required checks `build`, `security` and `policy` from GitHub Actions, with the branch up to date. No bypass, so automation running as an admin cannot skip the checks.

A new check name is a two-step change: the PR that adds it can only pass the checks `main` already requires (because `policy` comes from `main`), so add the new name to the ruleset after it merges.

Prove each gate live on a throwaway PR after any change to them: no `Intent:` line fails `policy` (step "Intent check"), a mapped change without its doc fails (step "Docs gate"), a protected change without `Approved-by` fails (step "Protected paths"); each passes once its line or doc is added.
