// Imported first, for its side effect: it catches the browser's install prompt, which can fire at startup.
import "../src/web/install.ts";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { registerOnLoad } from "../src/web/serviceWorker.ts";
import { createAppPrefs } from "../src/prefs/boot.ts";
import { PrefsProvider, usePref } from "../src/prefs/provider.tsx";
import { WELCOME_SEEN_PREF } from "../src/prefs/welcome.ts";
import { ConnectScreen } from "../src/screens/login/ConnectScreen.tsx";
import { LandingGate } from "../src/screens/landing/LandingGate.tsx";
import { RemovedNotice } from "../src/screens/more/RemovedNotice.tsx";
import { useTheme } from "../src/screens/theme.ts";
import { createAppSession } from "../src/session/boot.ts";
import { SessionProvider, useSession, useSessionState } from "../src/session/provider.tsx";

// Only a connected session reaches the tabs; every other state, restore failures included, shows
// the connect flow, so there is never a blank screen (it renders "Opening iDo…" while booting).
function Gate() {
  const state = useSessionState();
  const theme = useTheme();
  const session = useSession();
  // Android may pause the app mid-backfill; coming back to it carries on.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => { if (next === "active") void session.resumeHistory(); });
    return () => { sub.remove(); };
  }, [session]);
  const bar = theme.mode === "dark" ? "light" : "dark";
  // Anyone connected is not new, including someone signed in before the welcome existed. Marked here
  // because the connect flow is gone by the time a restore succeeds.
  const [, setWelcomeSeen] = usePref(WELCOME_SEEN_PREF);
  const connected = state.kind === "connected";
  useEffect(() => { if (connected) setWelcomeSeen(true); }, [connected, setWelcomeSeen]);
  return <><StatusBar style={bar} />{state.kind === "connected" ? <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.page } }} /> : <LandingGate><ConnectScreen /></LandingGate>}<RemovedNotice /></>;
}

export default function RootLayout() {
  const [session] = useState(createAppSession);
  const [prefs] = useState(createAppPrefs);
  // Web only in effect: registerOnLoad does nothing outside a production browser page.
  useEffect(() => { registerOnLoad(); }, []);
  return (
    <SafeAreaProvider>
      <PrefsProvider prefs={prefs}>
        <SessionProvider session={session}><Gate /></SessionProvider>
      </PrefsProvider>
    </SafeAreaProvider>
  );
}
