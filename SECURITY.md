# Security

iDo handles Garmin sign-in tokens and personal health data, so security reports matter to us.

## Report a vulnerability

Use GitHub's private reporting: the **Security** tab of this repository, then **Report a vulnerability**. Please do not open a public issue, pull request or discussion for a security problem.

Include what you found, where (file, URL or version), how to reproduce it, and what an attacker could do with it. We aim to reply within 7 days and to agree a disclosure date with you once a fix is ready. We credit reporters who want credit.

## In scope

- The app in this repository (getido.app), including sign-in, token storage and the on-device cache.
- The relay (`src/relay/`, `relay/`): anything that lets it store, leak or forward more than it should, reach a host outside its allowlist, or be used by a page it does not allow.
- `getido-mcp` (`packages/getido-mcp/`): its token and cache files, the local dashboard and relay, and the MCP tools.
- The getido.app headers and service worker (`public/`).
- The CI gates in this repository (`.github/`, `ci/`, `packages/gates/`).

## Out of scope

- Garmin's own services and accounts. Report those to Garmin.
- That the Garmin sign-in route is unofficial and Garmin can refuse it: this is documented.
- That anyone running a relay can see the traffic through it: this is documented, and the reason you can run your own.
- Findings that need a rooted or already compromised device, or physical access to an unlocked one.
- Rate limiting and denial of service against getido.app or the relay, and automated scanner output without a working impact.

## Supported versions

The current getido.app and the latest `getido-mcp` on npm.
