# Garmin sign-in (`src/garmin/auth`)

TypeScript port of the python-garminconnect sign-in (version 0.3.21, 2026-11-28): its SSO embed widget strategy and its DI OAuth2 token exchange. It runs in React Native and Node: no `node:` import, no `Buffer`, no `process` in this folder (a Jest test fails if there is). The fetch function, the clock, the random source, the sleep, the cookie jar and the token store are all passed in.

**This is an unofficial route.** The DI client ids it presents (`GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2` and three older ones) belong to the Garmin Connect mobile app; Garmin did not issue them to iDo. Garmin has not sanctioned the route and can break or refuse it without notice. Phase 1 uses it on the owner's own account only (owner's call, 2026-12-04). A public release needs another route or a new owner decision. The earlier garth flow used an OAuth consumer key served by a third party (`thegarth.s3.amazonaws.com`); that host and key are gone.

## Terms of use

Garmin Terms of Use, https://www.garmin.com/en-US/legal/terms-of-use/ (page "Effective Date: April 1, 2026", read 2026-12-05), Rules of Conduct, "No Spam, Malicious Software, or Other Damaging or Disruptive Activity", examples of violations:

> Using any process, whether automated or manual, that accesses, copies, or scrapes content from the Site through any means not purposely made available through the Site

> Attempting to gain unauthorized access to the Site, other accounts, or any systems or networks connected to the Site, whether through hacking or any other means

These clauses are about "the Site". Scripted sign-in with the mobile app's key is likely outside what Garmin allows. Garmin's developer program terms cover the official program, not this route. Risks: the owner's account can be rate-limited, challenged or locked; the SSO pages or the key can change.

## Flow

1. GET `sso.garmin.com/sso/embed` (sets the SSO session cookies).
2. GET `/sso/signin` with the widget parameters and `Referer: .../sso/embed`; the CSRF token is parsed from the HTML.
3. Wait 3 to 8 seconds (Cloudflare flags a rapid GET then POST), then POST username, password, `embed=true`, `_csrf` with `Referer` set to the sign-in URL. The reply page title says `Success` (service ticket `ST-...` parsed from the HTML), shows the MFA page (which can carry the sign-in page's title; the inline `mfaMethod` variable marks it), says the credentials are wrong, or is something else (a refusal).
4. MFA: for an email or SMS method, the code is requested at `/sso/verifyMFA/mfaCode` first, as the page's "Request a new code" link does. Then `askMfaCode()` is called and the code is POSTed to `/sso/verifyMFA/loginEnterMfaCode`.
5. DI exchange: POST `diauth.garmin.com/di-oauth2-service/oauth/token` with `grant_type=https://connectapi.garmin.com/di-oauth2-service/oauth/grant/service_ticket`, the ticket, `service_url=https://sso.garmin.com/sso/embed` and Basic auth with the client id (empty password). Each client id is tried in turn. `refresh()` POSTs `grant_type=refresh_token` with the stored refresh token and the client id that issued it, so the password is never needed again.
6. Profile display name: GET `connectapi.garmin.com/userprofile-service/socialProfile` with the bearer token.

Headers: SSO pages get a desktop Chrome `User-Agent`, `Accept` and `Accept-Language` (python-garminconnect's `DESKTOP_USER_AGENT`). `diauth` and `connectapi` get the Android app identity python-garminconnect sends (`GCM-Android-5.23`, `X-Garmin-User-Agent`, `X-Garmin-Client-Platform: Android` and the rest).

API (`index.ts`): `createGarminAuth(deps)` returns `login(credentials, askMfaCode)`, `restore()`, `refresh()`, `logout()`, `authedFetch(path, init)`. `login()` refuses an empty username or password with `InvalidCredentials` before any request. `authedFetch` takes a path on `connectapi.garmin.com` only, refreshes an expired token first, and retries once after a 401.

## Hosts

`ALLOWED_HOSTS = ["sso.garmin.com", "connectapi.garmin.com", "diauth.garmin.com"]`, https only, default port. Every request URL and the final `response.url` after redirects are checked; anything else throws `HostNotAllowed` and the response is dropped. A redirect is followed before `response.url` can be read, so a redirect to another host is caught after the call.

## Cookies

The flow never reads `Set-Cookie`. `PlatformCookieJar` (React Native) does nothing and sends `credentials: "include"`: Android keeps SSO cookies in a native jar the code cannot read. `ManualCookieJar` (the Node dev script) reads `headers.getSetCookie()`. `logout()` clears the tokens and the manual jar, but it cannot clear the native jar in Expo Go: the Garmin SSO cookie stays on the phone, so the browser-like session may survive until it expires, and the next `login()` may skip a prompt Garmin would otherwise show. It gives no access to the stored tokens, which are gone.

## What is stored

Only tokens, through `TokenStore`: the DI OAuth2 access token, refresh token and expiry, the DI client id that issued them, and the display name. `SecureStoreAdapter` takes an Expo SecureStore-shaped object and uses one key per value (`ido.garmin.<name>`). The dev script uses `scripts/fileTokenStore.ts`: `~/.ido-dev/tokens.json`, mode 600, outside the repo. Tokens written by the earlier OAuth1 version read as "not signed in". The password lives in memory during `login()`; it is never stored, logged or put in an error (tests check this on every failure path).

The refresh token gives read access to the account until Garmin revokes it; its lifetime is not documented (unverified). Treat it like a password.

**Revoke:** change the Garmin password (invalidates the sessions), and remove any session or connected app that Garmin Connect's account settings list. Then delete the token file.

## Failure modes

| Error | When | The app should show |
|---|---|---|
| `InvalidCredentials` | empty username or password (no request made), a 401 on the credential POST, the form again, or a page titled invalid or incorrect | "Garmin did not accept that username or password" and the form |
| `MfaRequired` | Garmin wants a code and no callback was given | a code prompt |
| `MfaInvalid` | the MFA page or the form comes back after the code | "wrong code", one more try |
| `NotSignedIn` | empty store, or the refresh token is rejected (store cleared) | the sign-in screen |
| `RateLimited` | HTTP 429 or 427, `retryAfterSeconds` when sent | "wait and try later"; no automatic retry |
| `Blocked` | a challenge page, a locked account, a refusal, an unknown page, every DI client id refused | "Garmin refused this route"; do not retry in a loop |
| `HostNotAllowed` | a URL or redirect outside the allowlist | a bug report, not a retry |
| `Network` | fetch failed, or 5xx | "check the connection" |

`Blocked.diagnostic` says where and how: `step` (`sso-embed`, `sso-signin-page`, `sso-signin-submit`, `sso-mfa-request`, `sso-mfa-submit`, `di-exchange`, `di-refresh`, `profile`), the final `host` and `path` (no query), the HTTP `status`, a `kind` (`cloudflare`, `challenge-page`, `account-locked`, `http-403`, `http-429`, `http-status`, `login-page-reserved`, `unknown`), the `Server` header, whether a `cf-ray` header came back, and an `excerpt`: the page title, else the start of the visible text, at most 200 characters. Before it is cut, the excerpt has the username, password, MFA code, ticket and tokens removed, plus any email address, `key=value` pair with a sensitive key, HTML `value` attribute and opaque string of 24 or more characters (`diagnostics.ts`, tests in `__tests__/diagnostics.test.ts`). `formatDiagnostic()` prints it one field per line.

## Live check

`pnpm garmin:live-check --date YYYY-MM-DD` signs in (or restores), prints the display name and that day's step count. The first line is the username prompt, then the password prompt (typing hidden); an empty answer is asked again and never sent. On `Blocked` it prints the diagnostic. It is for the owner's laptop and proves the route from Node, not the phone runtime. Imports use `.ts` extensions so Node runs the files directly; Metro resolves them too.

## On the phone

The app binds this module in `src/session/native.ts`: `expo-secure-store` behind `SecureStoreAdapter`, `PlatformCookieJar` (the native jar keeps the SSO cookies), `expo-crypto`'s `getRandomBytes` as the nonce source, and React Native's `fetch`. Nothing in this folder changed for it. `npx expo export --platform android` bundles it with Metro, which confirms the `.ts` import paths resolve and nothing here needs a Node-only module.

The connect flow is `src/screens/login/` over the session state machine in `src/session/session.ts`:

- **Widths.** Below 600 the screens below take the whole width. From 600 to 899 each is one centred column, at most 480 wide. From 900 there is no pager: the logo, the headline and the three welcome points sit on the left, and the form (or key form, or code field) in a 420 card on the right.
- **Waiting.** Every wait has a spinner and words. The session says what a sign in is waiting on (`signingIn.stage`): "Signing in to Garmin…" or "Checking your key…", then "Checking your code…", then "Getting your account…" (once sign-in has returned, while the saved history opens; Garmin's profile request is inside `login` and shows as signing in). After 8 seconds a step adds "This can take a minute.", after 30 "Still working. Garmin can be slow; keep this open.".
- **Welcome, once.** A signed-out phone with no error to show and no `welcomeSeen` pref gets three screens (what iDo does, your own usual, privacy), by swipe or Next, with Skip. Finishing or skipping sets the pref (`src/prefs/welcome.ts`), and so does any connected session (the gate, so someone signed in before the welcome existed never sees it); Disconnect keeps it.
- **Form.** Email and password (show and hide, autofill hints, the keyboard's Next and Done) go to `login`, the email as the username. While it runs the form is locked and the button shows a spinner and the step. Sign in is off while either field is empty.
- **Code.** When Garmin asks for a verification code, `login` awaits a callback and the screen shows one numeric field (one-time-code autofill); submitting resolves it and the screen stays, locked, while the code is checked. There is no resend or back button, because the pending sign-in cannot be cancelled: the screen says to close iDo and sign in again.
- **Password.** It lives in the screen's state only. After a refused sign-in it stays in the field to be corrected; once Garmin asks for a code it is cleared, and the form is gone as soon as Garmin accepts. It is never written anywhere.
- **First sync.** There is no waiting screen: the gate shows Today the moment Garmin accepts the sign in, and a "Fetching your data" panel on Today counts the first 9 days (newest first) with a row for sleep, heart, stress and steps, a row for workouts, and the newest 5 days as cards with their sleep and steps; the older days load behind it (see [sync order](../data/README.md), [Today](../../../docs/today.md)). A later sign in over a saved cache opens Today on the saved days with no panel.
- **Messages** (`src/screens/login/messages.ts`, one per typed error, none holding a username, password, token or URL): `InvalidCredentials` (check the username and password), `MfaInvalid` (sign in again for a new code), `NotSignedIn` (back to the form, sign in again), `RateLimited` (wait a while), `Network` (check the connection), `Blocked` and `HostNotAllowed` (Garmin is not available through the app right now, try again later; the app never retries by itself). Any other error shows a generic line.
- **After sign-in** the first sync fetches 90 days in two passes; a later one runs `syncRecent`. A sync that stops midway keeps what it saved and Today says the last sync did not finish; `NotSignedIn` during the sync goes back to the form.
- **Start.** The app calls `restore` silently. It shows the form when that fails, with a message if tokens had been saved (`NotSignedIn` after a rejected refresh) and none on a first launch. If the network is down and tokens are saved it stays connected and says it is offline, because the access token lasts about an hour and the cache is what the app shows.
- **Disconnect** calls `logout` (clears the tokens) and empties the four cache tables. The native SSO cookie stays, as noted above.
- **Preview (dev only).** `EXPO_PUBLIC_DEMO=1 EXPO_PUBLIC_ONBOARDING_PREVIEW=1` walks these screens over a stubbed session (`src/demo/onboarding.ts`): no request, nothing stored. It does nothing outside demo mode.


## Personal API key (`personal/`)

The second way in, kept because the sign-in above can break. It is Garmin's official Personal API, as its own client `garmin/connect-personal-api-python` uses it: no password, no SSO, no mobile app identity.

The user creates a key in Garmin Connect on the web (Settings, Personal API, https://connect.garmin.com/app/settings/personalApiToken) and pastes it into one masked field. `createPersonalAuth({ fetch, store, now })`:

- `connect(key)` POSTs `personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token` with `Authorization: ApiKey <key>` and `Accept: */*`. The reply is the bearer token as plain text. It then reads `/userprofile-service/userprofile/settings` for the display name, and only when both answered stores anything.
- `restore()` and `authedFetch(path)` use the stored bearer and exchange the key again when it is within a minute of expiry, or once after a 401. One exchange at a time.
- `logout()` removes everything from the device, and an exchange still in flight stores nothing.

**Hosts.** `personal.connectapi.garmin.com` only, https, checked before each call and on `response.url` after it. Requests are made with `credentials: "omit"`, so the phone and the browser attach no cookies of their own. In a browser the relay client is the fetch, and as for the sign-in it keeps the cookies Garmin's host sends back in the tab's memory and returns them on the next call; they are not stored.

**What is stored**, in the same token store (SecureStore on the phone, IndexedDB in a browser) under `ido.personal.<name>`: the key, the bearer token, its expiry and the display name. `ido.method` records which way in is in use (`garmin` or `personalKey`; absent means the Garmin sign-in). Connecting one way removes what the other had stored. The key is stored because there is no refresh token. It is never logged, and never in an error or a diagnostic (tests check every failure path).

**Expiry.** The bearer's expiry is the `exp` in the token (at most 24 hours, or the key's own expiry); one that cannot be read counts as an hour. The key lasts as long as the user chose when creating it.

**Revoke.** Delete the key in Garmin Connect (the same settings page). Sign out in iDo removes the key from the device but does not delete it at Garmin. A stored key that Garmin answers with 401 is removed from the device and the user is sent back to the form; after a 403 it is kept (`KeyRefusedForNow`: try again later, or create a new key if it keeps happening).

**Errors** are the types in the table below. `InvalidCredentials` (401 or 403 on the exchange; `MalformedKey`, with its own message, for a value that cannot be a key once surrounding spaces and line breaks are trimmed) and `NotSignedIn` (a stored key refused later) carry `via: "key"`, which picks the key wording. A challenge page is `Blocked`, with diagnostic steps `key-exchange` or `key-profile`.

**What it cannot give:** no Training Readiness, no Training Status, no strength exercise sets (see the [data README](../data/README.md#personal-api-source)).

The request shapes follow the official client and Garmin's published spec. The key route is new: if your key fails, please open an issue.

## Browser build

The web app uses this module unchanged, with the relay client as `fetch` and cookie jar, and keeps the tokens in the browser's own storage, not a secure store (see [architecture](../../../docs/architecture.md#web)). The connect screens say so: their wording comes from `src/platform/words.ts`, or `words.web.ts` in a browser, which puts one short line under the sign-in form: "Sign-in and your data pass through iDo's relay, which keeps no logs or copies.", with an "How the relay works" link that opens the explainer (what the relay sees, and how to run your own). No screen names the relay's address.

With a Personal API key the browser build goes through the same relay, which therefore sees the key; the key form says so in one line, the same way.

On the connect screens, "Use a Personal API key instead" under the sign-in form opens the key form (`KeyForm.tsx`), with one masked field, what a key cannot show, and a link to Garmin's key page. A key that stopped working opens the app on that form with its message.
