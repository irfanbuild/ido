// The how-to card for iPhone and iPad, which have no install prompt: the Share sheet is the way in.
// Plain words first (a screen reader reads the sentence), the two icons are only a picture of it. Opening the card
// moves focus to its words, so it is announced and a keyboard starts there; the owner puts focus back on its
// button when the card closes.
import { useEffect, useRef, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import type { PlatformHint } from "../../web/install.ts";
import type { Theme } from "../tokens.ts";
import { focusElement } from "./focus.ts";

export const COACH_SAFARI = "Tap Share (or ••• then Share), then Add to Home Screen.";
export const COACH_BROWSER = "Tap Share, then Add to Home Screen.";
export const COACH_BROWSER_NOTE = "In Chrome, Share is in the address bar; in Edge and Firefox, look in the menu.";
export const COACH_OTHER = "Open getido.app in Safari to install.";
export const COACH_DATA = "The home-screen app keeps its own data, so you sign in once more there.";

// A square with an arrow up out of it: iOS's Share.
export function ShareIcon({ color, size = 26 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 15V3M8 7l4-4 4 4M7 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-1" />
    </Svg>
  );
}

// A plus in a square: Add to Home Screen.
export function AddIcon({ color, size = 26 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={4} y={4} width={16} height={16} rx={3} />
      <Path d="M12 8.5v7M8.5 12h7" />
    </Svg>
  );
}

export function Coach({ theme, hint, onClose }: { theme: Theme; hint: Exclude<PlatformHint, "other">; onClose: () => void }) {
  const steps = hint !== "ios-inapp"; // a webview inside another app cannot add to the home screen
  const words = hint === "ios-safari" ? COACH_SAFARI : steps ? COACH_BROWSER : COACH_OTHER;
  // It opens below its button, which on a phone can be below the fold: bring it into view (a DOM element on the web).
  const card = useRef<ComponentRef<typeof View>>(null);
  const text = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    focusElement(text.current);
    (card.current as unknown as { scrollIntoView?: (o: object) => void } | null)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, []);
  return (
    <View ref={card} testID="install-coach" style={[s.card, { backgroundColor: theme.page, borderColor: theme.line }]}>
      <View ref={text} tabIndex={-1} style={s.focusable}><Text style={[s.words, { color: theme.text }]}>{words}</Text></View>
      {hint === "ios-browser" ? <Text style={[s.note, { color: theme.muted }]}>{COACH_BROWSER_NOTE}</Text> : null}
      {steps ? (
        <>
          <View style={s.steps} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <ShareIcon color={theme.text} />
            <Text style={[s.then, { color: theme.muted }]}>→</Text>
            <AddIcon color={theme.text} />
          </View>
          <Text style={[s.note, { color: theme.muted }]}>{COACH_DATA}</Text>
        </>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Close install help" onPress={onClose} hitSlop={6} style={s.close}>
        <Text style={[s.closeText, { color: theme.text }]}>Close</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  card: { alignSelf: "stretch", borderWidth: 1, borderRadius: 16, padding: 16, gap: 12, marginTop: 12 },
  focusable: { padding: 3, margin: -3, borderRadius: 4 }, // room for the focus ring
  words: { fontSize: 16, lineHeight: 23, fontWeight: "600" },
  steps: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  note: { fontSize: 15, lineHeight: 21 },
  then: { fontSize: 15 },
  close: { alignSelf: "flex-start", minHeight: 44, minWidth: 44, justifyContent: "center" },
  closeText: { fontSize: 15, fontWeight: "700", textDecorationLine: "underline" },
});
