// Decides, on every web visit, whether a visitor goes to the landing page or to the sign-in flow. The landing is a static
// page at /landing/ (public/landing/), not part of this app; this gate only sends people there. A visitor is sent when
// they are in a browser, signed out (with or without an error), not running as an installed app, and have not chosen
// "Or use it in the browser" in this browser session. Signed in goes to the app; the installed app and every Android and
// iOS build go straight to `children`, the existing connect flow, which is never touched.
//
// "Chose the browser" is remembered for the browser session only (browser.ts: sessionStorage, or memory for the page
// load when that is blocked), so a new session sees the landing again. It is set by "/?browser", by a boot at a /landing
// address, and by a signed in visit (so signing out in that session stays on the form, with its notice).
//
// Why this cannot loop: it redirects at most once per page load (a ref); never offline; never when the app was booted at
// a /landing path, where it resets the address to "/" and stays on the form for the session; and /landing/ is answered
// by the host's static page, never by the app shell (the service worker excludes it), so a redirect arrives at
// a page that does not run this gate. The page's own way back, "/?browser", sets the session flag first. When the browser
// says online but nothing loads, the redirect fails in the service worker, which sends the visitor to "/?browser" (not
// "/"), so the next load shows the form instead of redirecting again.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, View } from "react-native";
import { usePref } from "../../prefs/provider.tsx";
import { WELCOME_SEEN_PREF } from "../../prefs/welcome.ts";
import { useSessionState } from "../../session/provider.tsx";
import { useInstall } from "../install/useInstall.tsx";
import { useTheme } from "../theme.ts";
import { bootedAtLanding, browserChosen, chooseBrowser, goToLanding, hasBrowserParam, isOnline, launchedAsApp, resetToRoot } from "./browser.ts";

export function LandingGate({ children }: { children: ReactNode }) {
  const state = useSessionState();
  const theme = useTheme();
  const { installed } = useInstall();
  const web = Platform.OS === "web";
  // The home-screen app goes straight to sign-in: standalone (or another installed display mode) at the start of the
  // page, or opened at the manifest's start_url ("/?app"), which also covers installs that report no display mode.
  const [startedInstalled] = useState(() => installed || (web && launchedAsApp()));
  // "/?browser" is the landing page's "Or use it in the browser". The parameter is already out of the address bar (see
  // browser.ts); this reads whether it was there, once, before anything is decided.
  const [asked] = useState(() => web && hasBrowserParam());
  // The shell was served for a /landing address: the address goes back to "/" before the connect flow renders, so after
  // sign-in the router is at "/" and not at a path that is none of its screens.
  const [atLanding] = useState(() => web && bootedAtLanding());
  const [rooted, setRooted] = useState(false);
  // Whether this page load may redirect at all: online. Fixed at load, so a page that started offline never redirects.
  const [online] = useState(() => web && isOnline());
  // The browser was chosen in this session (or is, by the three ways above); a connected visit joins them.
  const [chosen, setChosen] = useState(() => web && (asked || atLanding || browserChosen()));
  const [welcomed, setWelcomed] = usePref(WELCOME_SEEN_PREF);
  const redirected = useRef(false);

  const connected = web && state.kind === "connected";
  const out = web && state.kind === "signedOut";
  // The connect flow shows its three-page welcome until `welcomeSeen`; "/?browser" and the installed app are past a landing
  // or an install, so the welcome is marked seen before the flow renders: one blank frame in the page colour, then the form,
  // never the pager. (welcomeSeen no longer decides the redirect, only the pager.)
  const marking = out && (asked || startedInstalled) && !welcomed;
  const redirecting = out && !marking && online && !chosen && !startedInstalled;

  useEffect(() => { if (marking) setWelcomed(true); }, [marking, setWelcomed]);
  useEffect(() => { if (asked || atLanding) chooseBrowser(); }, [asked, atLanding]);
  useEffect(() => {
    if (!connected) return;
    chooseBrowser();
    setChosen(true);
  }, [connected]);
  useEffect(() => {
    if (!atLanding) return;
    resetToRoot();
    setRooted(true);
  }, [atLanding]);
  useEffect(() => {
    if (!redirecting || redirected.current) return;
    redirected.current = true;
    goToLanding();
  }, [redirecting]);

  if ((atLanding && !rooted) || marking || redirecting) return <View testID="landing-blank" style={{ flex: 1, backgroundColor: theme.page }} />;
  return <>{children}</>;
}
