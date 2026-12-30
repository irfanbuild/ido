// One quiet card on Today, after the first sync: "Install iDo for one-tap access". Shown once: Not now, the
// browser's prompt answered, an install, or the how-to card opening all end it for good (INSTALL_NUDGE_PREF; the
// card stays up until it is closed). The home-screen app has its own storage, so it would otherwise ask again
// there. Not in demo mode, which stays clean for screenshots, and not before a first sync has finished.
import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { usePref } from "../../prefs/provider.tsx";
import { INSTALL_NUDGE_PREF } from "../../prefs/installNudge.ts";
import { useSessionState } from "../../session/provider.tsx";
import { useTheme } from "../theme.ts";
import { Coach } from "./Coach.tsx";
import { useInstallAction } from "./useInstall.tsx";

export const NUDGE_TITLE = "Install iDo for one-tap access";

export function InstallNudge() {
  const theme = useTheme();
  const session = useSessionState();
  const [done, setDone] = usePref(INSTALL_NUDGE_PREF);
  const finish = (): void => { setDone(true); };
  const { state, coach, press, close, buttonRef, expanded } = useInstallAction(finish);
  // Added from anywhere (the browser's own menu included): it has done its job.
  useEffect(() => { if (state.installed && !done) setDone(true); }, [state.installed, done, setDone]);
  const synced = session.kind === "connected" && session.demo !== true && session.info.lastSyncAt !== null;
  if (!coach && (done || !synced || !state.canInstall)) return null; // the card, once open, stays until closed
  return (
    <View testID="install-nudge" style={[s.card, { backgroundColor: theme.card, borderColor: theme.line }]}>
      <Text style={[s.title, { color: theme.text }]} accessibilityRole="header">{NUDGE_TITLE}</Text>
      {coach && state.platformHint !== "other" ? <Coach theme={theme} hint={state.platformHint} onClose={close} /> : (
        <View style={s.buttons}>
          <Pressable ref={buttonRef} accessibilityRole="button" accessibilityLabel="Install iDo" {...(expanded === undefined ? {} : { accessibilityState: { expanded } })} onPress={() => { void press(); }} style={[s.install, { backgroundColor: theme.buttonBg }]}>
            <Text style={[s.installText, { color: theme.buttonText }]}>Install</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Not now" onPress={finish} style={s.later}>
            <Text style={[s.laterText, { color: theme.muted }]}>Not now</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginHorizontal: 12, borderWidth: 1, borderRadius: 20, padding: 14, gap: 10 },
  title: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  buttons: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  install: { minHeight: 44, minWidth: 96, borderRadius: 999, paddingHorizontal: 20, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  installText: { fontSize: 15, fontWeight: "700" },
  later: { minHeight: 44, minWidth: 44, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
  laterText: { fontSize: 15, fontWeight: "600" },
});
