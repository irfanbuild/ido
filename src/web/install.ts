// "Install iDo" on the web: what the browser lets us offer, kept in one small store. No React here, so
// Jest runs it in Node with a fake window. The browser fires `beforeinstallprompt` (Chrome and Edge, on
// Android and desktop) once, possibly before the app has rendered, so the listener is registered when this
// module is first imported; app/_layout.tsx imports it for that, so it runs at startup. iPhone and iPad have no such event: the
// way in is Share, then Add to Home Screen, which we can only describe (platformHint).

// What the page is running in, as far as installing goes. On iOS, "ios-safari" and "ios-browser" (Chrome, Edge
// and Firefox, which can add to the home screen since iOS 16.4) get the Share steps; "ios-inapp" is a webview
// inside another app, which cannot, so it is told to open Safari. "other" is a browser we cannot help.
export type PlatformHint = "ios-safari" | "ios-browser" | "ios-inapp" | "other";
export type InstallChoice = "accepted" | "dismissed" | "unavailable";

export interface InstallState {
  canPrompt: boolean; // a real browser prompt is held and promptInstall() can show it
  installed: boolean; // already added: running standalone, or the browser said so
  platformHint: PlatformHint;
  // The one question every install button asks: is there anything to do when it is pressed?
  canInstall: boolean;
}

// The slice of `BeforeInstallPromptEvent` we use (it is not in the DOM typings).
export interface PromptEvent {
  preventDefault(): void;
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// The slice of `window` this store reads, so a test can hand it a fake.
export interface InstallWindow {
  addEventListener(type: string, listener: (event: never) => void): void;
  matchMedia?(query: string): { matches: boolean; addEventListener?(type: "change", listener: () => void): void };
  navigator: { userAgent: string; platform?: string; maxTouchPoints?: number; standalone?: boolean };
  // Set by public/browser-param.js when the page was opened at the manifest's start_url ("/?app").
  __idoAppLaunch?: boolean;
  sessionStorage?: { getItem(key: string): string | null };
}

export interface InstallStore {
  getState(): InstallState;
  subscribe(listener: () => void): () => void;
  promptInstall(): Promise<InstallChoice>;
}

// Chrome, Edge and Firefox on iOS name themselves in the user agent.
const IOS_BROWSER = /CriOS|EdgiOS|FxiOS/;
// Webviews inside other apps name the app, or lack the "Safari" and "Version" tokens a browser sends.
// The list also holds a few smaller browsers (Opera, DuckDuckGo, Whale): some of them could add to the home
// screen, but "open in Safari" is a safe answer for them, so they stay here.
// Not detectable: SFSafariViewController views (Gmail, Mail links, many apps) send Safari's own user agent, so
// they read as ios-safari and are shown the Share steps, which their toolbar may not offer. Nothing tells them apart.
const IOS_INAPP = /OPiOS|OPT\/|DuckDuckGo|GSA\/|FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|Twitter|Pinterest|LinkedInApp|Whale/;

export function detectPlatform(nav: InstallWindow["navigator"]): PlatformHint {
  const ua = nav.userAgent;
  // iPadOS asks for desktop sites by default, and then calls itself a Mac with a touch screen.
  const ios = /iPhone|iPad|iPod/.test(ua) || (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
  if (!ios) return "other";
  if (IOS_BROWSER.test(ua)) return "ios-browser";
  return /Safari\//.test(ua) && /Version\//.test(ua) && !IOS_INAPP.test(ua) ? "ios-safari" : "ios-inapp";
}

// Display modes an installed app can open in: the manifest asks for standalone, but a browser may use another.
// Not fullscreen: an ordinary browser tab under F11 or the Fullscreen API matches it too.
export const INSTALLED_MODES = ["standalone", "minimal-ui", "window-controls-overlay"] as const;
export function isStandalone(win: InstallWindow): boolean {
  try {
    return INSTALLED_MODES.some((m) => win.matchMedia?.(`(display-mode: ${m})`).matches === true) || win.navigator.standalone === true;
  } catch { return false; }
}

// Opened at the manifest's start_url, in any display mode: the installed app, so no install buttons inside it.
// The flag and the session key come from public/browser-param.js (APP_KEY in src/screens/landing/browser.ts).
function openedAsApp(win: InstallWindow): boolean {
  if (win.__idoAppLaunch === true) return true;
  try { return win.sessionStorage?.getItem("ido.appLaunch") === "1"; } catch { return false; }
}

export function createInstallStore(win: InstallWindow | undefined): InstallStore {
  const listeners = new Set<() => void>();
  let held: PromptEvent | undefined;
  let inflight: Promise<InstallChoice> | undefined; // the prompt on screen: pressing again joins it
  let installed = false;
  const hint: PlatformHint = win === undefined ? "other" : detectPlatform(win.navigator);
  const build = (): InstallState => {
    const canPrompt = held !== undefined && !installed;
    return { canPrompt, installed, platformHint: hint, canInstall: !installed && (canPrompt || hint !== "other") };
  };
  let state = build();
  const refresh = (): void => {
    const next = build();
    if (next.canPrompt === state.canPrompt && next.installed === state.installed) return;
    state = next; // a new object only on a change, so React can use it as a snapshot
    for (const l of listeners) l();
  };

  if (win !== undefined) {
    installed = isStandalone(win) || openedAsApp(win);
    state = build();
    win.addEventListener("beforeinstallprompt", (event: PromptEvent) => {
      event.preventDefault(); // no mini-infobar: our own buttons ask instead
      held = event;
      refresh();
    });
    win.addEventListener("appinstalled", () => { installed = true; held = undefined; refresh(); });
    try {
      win.matchMedia?.("(display-mode: standalone)").addEventListener?.("change", () => { if (isStandalone(win)) { installed = true; held = undefined; refresh(); } });
    } catch { /* an old browser: the check at start is enough */ }
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => void listeners.delete(listener); },
    promptInstall() {
      if (inflight !== undefined) return inflight;
      const event = held;
      if (event === undefined || installed) return Promise.resolve("unavailable");
      // The button stays until the user has chosen, so it does not vanish under their finger or focus; a prompt
      // can be shown once, so the event goes after.
      inflight = (async (): Promise<InstallChoice> => {
        try {
          await event.prompt();
          const { outcome } = await event.userChoice;
          return outcome;
        } catch { return "dismissed"; } finally {
          inflight = undefined;
          if (held === event) held = undefined;
          refresh();
        }
      })();
      return inflight;
    },
  };
}

// The app's own store, bound to the page. On Android and iOS builds there is no browser, so it offers nothing (React Native has a `window` but no `document`).
// Created on import: that is what catches an event fired at startup, so app/_layout.tsx imports this file.
const inBrowser = typeof window !== "undefined" && typeof document !== "undefined" && typeof window.addEventListener === "function";
export const install: InstallStore = createInstallStore(inBrowser ? (window as unknown as InstallWindow) : undefined);
