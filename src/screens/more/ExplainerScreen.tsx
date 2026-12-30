// "How iDo reads your data": sources, the usual range, gaps, the relay, and that this is not medical advice.
import { router, useLocalSearchParams } from "expo-router";
import { useContext, useRef } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { useStatusStrip } from "../StatusStrip.tsx";
import { useTheme } from "../theme.ts";
import { TextLink } from "./rows.tsx";

export const RELAY_HOWTO_URL = "https://github.com/irfanbuild/ido/tree/main/relay";

const PARTS: { title: string; lines: string[] }[] = [
  { title: "Where it comes from", lines: [
    "Everything comes from your Garmin account: daily health readings, activities and strength sets. iDo makes up no scores.",
    "On your phone, iDo talks to Garmin directly.",
    "Connected with a Personal API key, there is no Training Readiness and there are no strength sets.",
  ] },
  { title: "Your usual range", lines: [
    "iDo compares a number with your own last 14 days, not with other people. Until there are enough days it says it is still learning.",
  ] },
  { title: "Gaps", lines: [
    "A day your watch did not record, or has not synced to Garmin yet, is shown as missing. It is never counted as zero.",
  ] },
  { title: "On the web", lines: [
    "A browser cannot reach Garmin itself, so your sign-in and data pass through a small relay. The relay keeps no logs or copies, but it sees your password and data in transit.",
    "Whoever runs a relay can watch traffic as it passes, and it keeps short-lived counters to limit requests. Running your own relay avoids trusting ours.",
  ] },
  { title: "Not medical advice", lines: ["iDo shows patterns in your own data. It does not diagnose or treat anything."] },
];

// The page behind More's "How the relay works", with a Back that goes back in the router.
export function ExplainerScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const back = (): void => { if (router.canGoBack()) router.back(); else router.replace("/more"); };
  return <Explainer {...(section === undefined ? {} : { section })} onBack={back} />;
}

// The same page for the connect flow, which has no router stack: the caller says where Back goes.
export function Explainer({ section, onBack }: { section?: string; onBack: () => void }) {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  // More's "How the relay works" asks for the web part; scroll there once it has a place.
  // Scroll to the section once; a later relayout (rotation, text size) must not pull the reader back.
  const scrolled = useRef(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const { top, scrollProps, strip } = useStatusStrip(); // the scroll above can take text under the status icons
  return (
    <View style={[s.root, { backgroundColor: theme.page }]}>
      <ScrollView {...scrollProps} ref={scroll} testID="explainer-scroll" style={{ backgroundColor: theme.page }} contentContainerStyle={[s.screen, { paddingTop: top + 8, paddingBottom: (insets?.bottom ?? 0) + 24 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={s.back}>
          <Text style={[s.line, { color: theme.text }]}>‹ Back</Text>
        </Pressable>
        <Text style={[s.title, { color: theme.text }]} accessibilityRole="header">How iDo reads your data</Text>
        {PARTS.map((p) => (
          <View key={p.title} style={s.part} testID={`part-${p.title}`}
            {...(section === "web" && p.title === "On the web" ? { onLayout: (e) => { if (scrolled.current) return; scrolled.current = true; scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - top - 8), animated: false }); } } : {})}>
            <Text style={[s.heading, { color: theme.text }]} accessibilityRole="header">{p.title}</Text>
            {p.lines.map((l) => <Text key={l} style={[s.line, { color: theme.body }]}>{l}</Text>)}
            {p.title === "On the web" ? (
              <View style={s.start}><TextLink theme={theme} label="Run your own relay" onPress={() => { Linking.openURL(RELAY_HOWTO_URL).catch(() => undefined); }} /></View>
            ) : null}
          </View>
        ))}
      </ScrollView>
      {strip}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  screen: { width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 16, gap: 20 },
  back: { minHeight: 44, minWidth: 64, justifyContent: "center", alignSelf: "flex-start" },
  title: { fontSize: 30, fontWeight: "700" },
  part: { gap: 8 },
  heading: { fontSize: 20, fontWeight: "700" },
  line: { fontSize: 16, lineHeight: 23 },
  start: { alignItems: "flex-start" },
});
