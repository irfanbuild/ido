// Styles shared by the screens, and the hook that gives a screen its dark or light tokens.
import { StyleSheet, useColorScheme } from "react-native";
import { usePref } from "../prefs/provider.tsx";
import { THEME_PREF } from "../prefs/theme.ts";
import { useTabBarSpace } from "./tabSpace.ts";
import { PALETTES, type Mode, type Theme } from "./tokens.ts";

export type { Theme } from "./tokens.ts";

// The choice made in More (System follows the phone). EXPO_PUBLIC_THEME=dark|light wins over it
// (screenshots; app.json lets the phone decide). Metro inlines the literal at bundle time.
export function useTheme(): Theme {
  const scheme = useColorScheme();
  const [choice] = usePref(THEME_PREF);
  const forced = process.env.EXPO_PUBLIC_THEME;
  const wanted = forced === "dark" || forced === "light" ? forced : choice === "system" ? scheme : choice;
  const mode: Mode = wanted === "dark" ? "dark" : "light";
  return PALETTES[mode];
}

interface Colors { page: string; text: string; muted: string; error: string; inputBorder: string; accent: string; onAccent: string; border: string; nudge: string; bottom?: number }

const make = (c: Colors) => StyleSheet.create({
  screen: { flex: 1, padding: 24, backgroundColor: c.page, justifyContent: "center" },
  title: { fontSize: 24, fontWeight: "700", marginBottom: 12, color: c.text },
  text: { fontSize: 16, marginBottom: 8, color: c.text },
  note: { fontSize: 14, marginBottom: 8, color: c.muted },
  error: { fontSize: 15, marginBottom: 12, color: c.error },
  input: { borderWidth: 1, borderColor: c.inputBorder, borderRadius: 6, padding: 10, fontSize: 16, marginBottom: 12, color: c.text },
  button: { backgroundColor: c.accent, borderRadius: 6, padding: 12, alignItems: "center", marginTop: 4 },
  buttonText: { color: c.onAccent, fontSize: 16, fontWeight: "600" },
  secondary: { borderWidth: 1, borderColor: c.accent, borderRadius: 6, padding: 12, alignItems: "center", marginTop: 12 },
  scroll: { padding: 24, paddingTop: 48, paddingBottom: c.bottom, backgroundColor: c.page },
  row: { flexDirection: "row", gap: 8, marginBottom: 12 },
  card: { borderWidth: 1, borderColor: c.border, borderRadius: 8, padding: 10, marginBottom: 8 },
  nudge: { fontSize: 15, marginVertical: 8, paddingLeft: 10, borderLeftWidth: 3, borderLeftColor: c.nudge, color: c.text },
  secondaryText: { color: c.accent, fontSize: 16, fontWeight: "600" },
});

// The same shapes in the theme's colours, with room under the floating tab bar.
export function useStyles() {
  const t = useTheme();
  const bottom = useTabBarSpace();
  return make({ page: t.page, text: t.text, muted: t.muted, error: t.error, inputBorder: t.muted, accent: t.sleep, onAccent: t.page, border: t.line, nudge: t.sleep, bottom });
}
