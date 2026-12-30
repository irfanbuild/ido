# iDo Garmin relay

A Cloudflare Worker that lets a web page talk to Garmin. A browser cannot call Garmin itself: Garmin's servers send no `Access-Control-Allow-Origin` for other sites, and a page cannot send or read cookies, `User-Agent` or `Referer` for another site. The relay passes each request through and hands the reply back. Code: [`src/relay/handler.ts`](../src/relay/handler.ts) (the Worker) and [`src/relay/client.ts`](../src/relay/client.ts) (the browser side).

## What it does and does not do
- Passes only the calls iDo makes, on four hosts: the sign-in pages and MFA on `sso.garmin.com`, the token exchange on `diauth.garmin.com`, GETs on `connectapi.garmin.com`, and on `personal.connectapi.garmin.com` the Personal API token exchange and five reads only (profile settings, the activity search, daily summaries, sleep summaries and HRV by date range). Anything else gets a 404 without a call. GET and POST only; a request needs an `Origin` header.
- Rate limits per caller address, about 150 calls a minute and 10 sign-in page posts a minute (Cloudflare counts per location, so these are approximate). A relay limit answers 429 with `x-ido-limit: relay`, so a page can tell it from Garmin's own 429. The limits are there so the relay cannot be used to hammer Garmin's sign-in (which would get every relay's address blocked).
- Stores nothing: no KV, no database, no stored logs (`observability` off), no cookies. The operator can still watch live traffic (`wrangler tail` or the dashboard's real-time logs), headers included. Garmin's cookies come back to the page as `x-ido-set-cookie` and the page sends them on the next call; they live in the tab's memory.
- Does not follow redirects; the page does, so every hop goes back through the allowlist.
- It does see what passes through it, including a Garmin password during sign-in and the tokens after it. That is why it is open source and why anyone can deploy their own: run your own relay if you do not want to trust someone else's.

## Deploy your own
1. A free Cloudflare account and Node 22 or later.
2. `cd relay && npx wrangler deploy --config wrangler.toml` (the `--config` matters: the repo root has the getido.app config, which wrangler would otherwise pick up; log in when asked, or set `CLOUDFLARE_API_TOKEN` with the "Edit Cloudflare Workers" template).
3. Set `ALLOWED_ORIGINS` to your page's origin (comma-separated), so only your page can use the relay: `npx wrangler deploy --config wrangler.toml --var "ALLOWED_ORIGINS:https://your.site,http://localhost:8787"`. Empty means any origin, which leaves your relay open to anyone's page. An entry may hold one `*` for a single host label, for preview hosts: `https://*-getido.<subdomain>.workers.dev`. iDo's own relay allows getido.app and the local test page only.
4. If you also host the web app yourself with `EXPO_PUBLIC_RELAY_URL` pointing at your relay, add your relay's origin to `connect-src` in `public/_headers`, or the browser blocks it (it shows as a network error).

The address is `https://ido-garmin-relay.<your-subdomain>.workers.dev`. A one-click "Deploy to Cloudflare" button can be added once the repo is public (the button needs a public repo).

## Request format
`<relay>/<garmin host>/<path>?<query>`. A request header `x-ido-h-<name>` is sent to Garmin as `<name>` (for `cookie`, `user-agent`, `referer`, `origin`, which a page cannot set). No other `x-ido-h-*` name is mapped. The browser's own `origin`, `referer`, `cookie`, `sec-*`, `cf-*` and forwarding headers are dropped; its other headers (`user-agent` when not overridden, `accept-language`) pass through. A 3xx comes back as 200 with `x-ido-status` and `x-ido-location`.
