// The frame and the pieces the connect flow screens share, in the theme's colours (v6 look).
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { Wordmark } from "../../brand/Wordmark.tsx";
import type { SignInStage } from "../../session/session.ts";
import { MEDIUM_WIDTH, WIDE_WIDTH } from "../layout.ts";
import { useStatusStrip } from "../StatusStrip.tsx";
import { useTheme } from "../theme.ts";

export function useInsets() {
  return useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
}

export const STAGE_TEXT: Record<SignInStage, string> = {
  signIn: "Signing in to Garmin…",
  key: "Checking your key…",
  code: "Checking your code…",
  account: "Getting your account…",
};
export const SLOW_MS = 8000;
export const VERY_SLOW_MS = 30000;

export const SLOW_TEXT = "This can take a minute.";
export const SLOW_LONG_TEXT = "This can take a few minutes.";

function Slow({ long }: { long: boolean }) {
  const theme = useTheme();
  const [text, setText] = useState<string>();
  useEffect(() => {
    const slow = setTimeout(() => { setText(long ? SLOW_LONG_TEXT : SLOW_TEXT); }, SLOW_MS);
    const slower = setTimeout(() => { setText("Still working. Garmin can be slow; keep this open."); }, VERY_SLOW_MS);
    return () => { clearTimeout(slow); clearTimeout(slower); };
  }, [long]);
  // The live region is there from the start and only its words change: a region that appears
  // together with its text is often not announced by screen readers.
  return (
    <Text testID="slow-line" accessibilityLiveRegion="polite" style={[s.quiet, s.centred, { color: theme.muted }, text === undefined ? s.collapsed : null]}>
      {text ?? ""}
    </Text>
  );
}
// The calm line under a wait that goes on. The clock starts again with each step.
// `long` is for waits measured in minutes, like the first sync.
export function SlowLine({ step, long = false }: { step: string; long?: boolean }) {
  return <Slow key={step} long={long} />;
}

// A spinner with what is being waited for, for the screens that have no button to carry it.
// `live` off for a label that changes often (a day count), so it is not read out on every change.
export function Waiting({ label, live = true }: { label: string; live?: boolean }) {
  const theme = useTheme();
  return (
    <View style={s.waiting} accessibilityLiveRegion={live ? "polite" : "none"}>
      <ActivityIndicator color={theme.text} />
      <Text style={[s.waitingText, { color: theme.body }]}>{label}</Text>
    </View>
  );
}

// Set inside the wide window's form card, so the cards within it draw no second frame.
const InPanel = createContext(false);

// A scrolling page that stays clear of the keyboard and the system bars. A phone gets the whole width, a
// wider window one centred column, and a wide window shows `aside` beside the column, which becomes a card.
export function Page({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  const theme = useTheme();
  const inset = useInsets();
  const { width } = useWindowDimensions();
  const { scrollProps, strip } = useStatusStrip();
  const two = aside !== undefined && width >= WIDE_WIDTH;
  return (
    <KeyboardAvoidingView behavior="padding" style={[s.fill, { backgroundColor: theme.page }]}>
      <ScrollView {...scrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, { paddingTop: inset.top + 24, paddingBottom: inset.bottom + 24 }]}>
        {two ? (
          <View testID="connect-panes" style={s.panes}>
            <View style={s.aside}>{aside}</View>
            <View testID="connect-panel" style={[s.panel, { backgroundColor: theme.card, borderColor: theme.line }]}>
              <InPanel.Provider value>{children}</InPanel.Provider>
            </View>
          </View>
        ) : width >= MEDIUM_WIDTH ? <View testID="connect-column" style={s.column}>{children}</View> : children}
      </ScrollView>
      {strip}
    </KeyboardAvoidingView>
  );
}

// The left pane of a wide window: the logo and what the three welcome screens say, all at once.
export function About({ points }: { points: { title: string; lines: string[] }[] }) {
  const theme = useTheme();
  const [first, ...rest] = points;
  if (first === undefined) return null;
  return (
    <>
      <View style={s.mark}><Wordmark height={56} variant={theme.mode === "dark" ? "onDark" : "onLight"} /></View>
      <Title>{first.title}</Title>
      {first.lines.map((l) => <Line key={l}>{l}</Line>)}
      {rest.map((p) => (
        <View key={p.title} style={s.point}>
          <Text style={[s.pointTitle, { color: theme.text }]}>{p.title}</Text>
          {p.lines.map((l) => <Line key={l}>{l}</Line>)}
        </View>
      ))}
    </>
  );
}

export function Title({ children }: { children: string }) {
  const theme = useTheme();
  return <Text accessibilityRole="header" style={[s.title, { color: theme.text }]}>{children}</Text>;
}

export function Line({ children, quiet }: { children: string; quiet?: boolean }) {
  const theme = useTheme();
  return <Text style={[quiet ? s.quiet : s.line, { color: quiet ? theme.muted : theme.body }]}>{children}</Text>;
}

export function Card({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const inPanel = useContext(InPanel);
  return <View style={inPanel ? s.plain : [s.card, { backgroundColor: theme.card, borderColor: theme.line }]}>{children}</View>;
}

// While `busy` the button is locked and shows a spinner beside the label, which says what is under way.
export function Button({ label, onPress, disabled, busy }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  const theme = useTheme();
  const off = disabled === true || busy === true;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: off, busy: busy === true }} disabled={off} onPress={onPress} style={[s.button, { backgroundColor: theme.buttonBg, opacity: off && !busy ? 0.4 : 1 }]}>
      {busy ? <ActivityIndicator size="small" color={theme.buttonText} /> : null}
      <Text style={[s.buttonText, { color: theme.buttonText }]}>{label}</Text>
    </Pressable>
  );
}

// A quiet underlined link, for the way to the other form and to Garmin's key page.
export function Link({ label, onPress, disabled, role = "button" }: { label: string; onPress: () => void; disabled?: boolean; role?: "button" | "link" }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole={role} accessibilityState={{ disabled: disabled === true }} disabled={disabled} onPress={onPress} style={s.textLink}>
      <Text style={[s.textLinkText, { color: theme.muted }]}>{label}</Text>
    </Pressable>
  );
}

export const s = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 20 },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, marginBottom: 10 },
  line: { fontSize: 15, lineHeight: 22, marginBottom: 10 },
  quiet: { fontSize: 13, lineHeight: 19, marginTop: 12 },
  card: { borderWidth: 1, borderRadius: 20, padding: 14, marginTop: 8 },
  label: { fontSize: 10, fontWeight: "700", letterSpacing: 1.8, textTransform: "uppercase", marginBottom: 6 },
  field: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 14, marginBottom: 14 },
  input: { flex: 1, minWidth: 0, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  button: { flexDirection: "row", justifyContent: "center", gap: 10, borderRadius: 999, paddingVertical: 14, alignItems: "center", marginTop: 4 },
  buttonText: { fontSize: 15, fontWeight: "700", flexShrink: 1, textAlign: "center" },
  textLink: { minHeight: 44, justifyContent: "center", alignItems: "center", alignSelf: "center", paddingHorizontal: 12, marginTop: 8 },
  textLinkText: { fontSize: 14, fontWeight: "600", textDecorationLine: "underline" },
  panes: { flexDirection: "row", alignItems: "center", gap: 64, width: "100%", maxWidth: 960, alignSelf: "center" },
  aside: { flex: 1, maxWidth: 480 },
  panel: { width: 420, marginLeft: "auto", borderWidth: 1, borderRadius: 20, padding: 24 },
  column: { width: "100%", maxWidth: 480, alignSelf: "center" },
  plain: { marginTop: 8 },
  mark: { alignSelf: "flex-start", marginBottom: 32 },
  point: { marginTop: 16 },
  pointTitle: { fontSize: 19, fontWeight: "700", marginBottom: 6 },
  centred: { textAlign: "center" },
  collapsed: { marginTop: 0, height: 0, lineHeight: 0 },
  waiting: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginVertical: 8 },
  waitingText: { fontSize: 15, lineHeight: 22 },
});
