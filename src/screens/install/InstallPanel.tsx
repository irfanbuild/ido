// The install button for the welcome screens: a plain line about it, our own Install button, and the how-to
// card on iPhone and iPad. Renders nothing where installing is not possible (see useInstall).
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme.ts";
import { Coach } from "./Coach.tsx";
import { useInstallAction } from "./useInstall.tsx";

export const INSTALL_LINE = "Works best added to your home screen.";

export function InstallPanel() {
  const theme = useTheme();
  const { state, coach, press, close, buttonRef, expanded } = useInstallAction();
  if (!state.canInstall) return null;
  return (
    <View testID="install-panel" style={s.panel}>
      <Text accessibilityRole="header" style={[s.title, { color: theme.text }]}>Install</Text>
      <Text style={[s.line, { color: theme.body }]}>{INSTALL_LINE}</Text>
      <Pressable ref={buttonRef} accessibilityRole="button" accessibilityLabel="Install iDo" {...(expanded === undefined ? {} : { accessibilityState: { expanded } })} onPress={() => { void press(); }} style={[s.button, { borderColor: theme.muted }]}>
        <Text style={[s.buttonText, { color: theme.text }]}>Install iDo</Text>
      </Pressable>
      {coach && state.platformHint !== "other" ? <Coach theme={theme} hint={state.platformHint} onClose={close} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  panel: { marginTop: 16, alignItems: "flex-start" },
  title: { fontSize: 19, fontWeight: "700", marginBottom: 6 },
  line: { fontSize: 15, lineHeight: 22, marginBottom: 10 },
  button: { minHeight: 48, borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 10, alignItems: "center", justifyContent: "center", alignSelf: "flex-start" },
  buttonText: { fontSize: 15, fontWeight: "700", flexShrink: 1, textAlign: "center" },
});
