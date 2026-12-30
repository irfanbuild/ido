// The few things the landing gate asks of the browser, in one place so a test can replace them. Each is safe where
// there is no `window` (Android and iOS builds, Node) or the browser refuses (a blocked sessionStorage throws).
export const LANDING_PATH = "/landing/";
export const BROWSER_PARAM = "browser"; // the static page's "Or use it in the browser" goes to "/?browser"
export const APP_PARAM = "app"; // the manifest's start_url, "/?app": opened from the home screen or the installed app
export const APP_KEY = "ido.appLaunch"; // set by public/browser-param.js for the browser session
const CHOSEN_KEY = "ido.browserChosen";

type Loc = { search: string; pathname: string; hash: string; replace(url: string): void };
const loc = (): Loc | undefined => (globalThis as { location?: Loc }).location;

// "/?browser" is the landing's "Or use it in the browser". `public/browser-param.js`, a blocking script in the page
// head, takes it out of the address bar before the bundle runs and leaves `__idoBrowserParam`; expo-router reads the
// address as it starts and writes it back once mounted, so a strip done from the app (an effect) is undone and the bar
// keeps "/?browser". Where that script did not run (a dev server with another template, a blocked script) the strip
// is done here instead, when this module loads, so the gate still knows. The answer is fixed at load.
const seen = (globalThis as { __idoBrowserParam?: boolean }).__idoBrowserParam === true || takeBrowserParam();
export function hasBrowserParam(): boolean {
  return seen;
}

// "/?app" (the manifest's start_url): the page was opened as the installed app, whatever display mode the browser
// reports. The head script strips it and keeps it for the browser session; where it did not run, the strip is done here.
const appLaunch = (globalThis as { __idoAppLaunch?: boolean }).__idoAppLaunch === true || takeParam(APP_PARAM) || appKeptForSession();
export function launchedAsApp(): boolean {
  return appLaunch;
}
function appKeptForSession(): boolean {
  try { return (globalThis as { sessionStorage?: Storage }).sessionStorage?.getItem(APP_KEY) === "1"; } catch { return false; }
}

// Takes the parameter out of the address bar, keeping any other parameter and the hash. True when it was there.
export function takeBrowserParam(): boolean {
  return takeParam(BROWSER_PARAM);
}
function takeParam(name: string): boolean {
  try {
    const l = loc();
    if (l === undefined) return false;
    const params = new URLSearchParams(l.search);
    if (!params.has(name)) return false;
    params.delete(name);
    const rest = params.toString();
    const h = (globalThis as { history?: { replaceState(state: unknown, title: string, url: string): void; state?: unknown } }).history;
    h?.replaceState(h.state ?? null, "", `${l.pathname}${rest === "" ? "" : `?${rest}`}${l.hash}`);
    return true;
  } catch { return false; /* the address stays as it is */ }
}

// Offline, the service worker answers a navigation with the app shell; a redirect then helps no one, and the sign-in flow
// is what works offline.
export function isOnline(): boolean {
  return (globalThis as { navigator?: { onLine?: boolean } }).navigator?.onLine !== false;
}

// "I am using it in the browser" for this browser session (sessionStorage: it lasts until the tab or window is closed,
// and a new session asks again). If storage is blocked it is kept in this module for the page load, which is all that
// can be promised then.
let chosenHere = false;
export function browserChosen(): boolean {
  if (chosenHere) return true;
  try { return (globalThis as { sessionStorage?: Storage }).sessionStorage?.getItem(CHOSEN_KEY) === "1"; } catch { return false; }
}
export function chooseBrowser(): void {
  chosenHere = true;
  try { (globalThis as { sessionStorage?: Storage }).sessionStorage?.setItem(CHOSEN_KEY, "1"); } catch { /* kept in memory */ }
}

// The app booted at a /landing path: the host answered with the app shell for the landing's own address. expo-router
// would otherwise start at /landing, which is no screen of this app, and stay there after sign-in.
export function bootedAtLanding(): boolean {
  try { return /^\/landing(\/|$)/.test(loc()?.pathname ?? ""); } catch { return false; }
}
// Back to "/" in the address bar, keeping nothing else (no search, no hash, no history state).
export function resetToRoot(): void {
  try {
    (globalThis as { history?: { replaceState(state: unknown, title: string, url: string): void } }).history?.replaceState(null, "", "/");
  } catch { /* the address stays as it is */ }
}

export function goToLanding(): void {
  loc()?.replace(LANDING_PATH);
}
