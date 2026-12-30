// Three short screens before the first sign-in: swipe or Next, or Skip.
import { useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { WORDS } from "../../platform/words";
import { InstallPanel } from "../install/InstallPanel.tsx";
import { MEDIUM_WIDTH } from "../layout.ts";
import { useTheme } from "../theme.ts";
import { Illustration, type Drawing } from "./illustrations.tsx";
import { About, Button, Line, s, Title, useInsets } from "./ui.tsx";

export const WELCOME: { drawing: Drawing; title: string; lines: string[] }[] = [
  { drawing: "meaning", title: "Your Garmin data, made clear", lines: ["What your numbers mean comes first. The numbers themselves are one tap away."] },
  { drawing: "usual", title: "Against your own usual", lines: ["Real data only, compared with your last two weeks. No invented scores."] },
  {
    drawing: "private", title: "Private by design", lines: [
      WORDS.welcomeLogin,
      WORDS.welcomeData,
    ],
  },
];

// A wide window shows all three beside the sign-in form instead of paging through them.
export function WelcomeAside() {
  return <><About points={WELCOME} /><InstallPanel /></>;
}

export function Welcome({ onDone }: { onDone: () => void }) {
  const theme = useTheme();
  const inset = useInsets();
  const window = useWindowDimensions().width;
  const column = window >= MEDIUM_WIDTH; // a tablet or a narrow browser window gets one centred column
  const width = column ? 480 : window; // one page of the pager
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const [page, setPage] = useState(0);
  const last = page === WELCOME.length - 1;
  const next = (): void => {
    if (last) { onDone(); return; }
    pager.current?.scrollTo({ x: (page + 1) * width, animated: true });
    setPage(page + 1);
  };
  const swiped = (e: NativeSyntheticEvent<NativeScrollEvent>): void => {
    setPage(Math.min(WELCOME.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width))));
  };
  return (
    <View style={[s.fill, { backgroundColor: theme.page, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 20 }]}>
      <View testID="welcome-column" style={[s.fill, column ? own.column : null]}>
        <View style={own.top}>
          <Pressable accessibilityRole="button" onPress={onDone} hitSlop={8} style={own.skip}>
            <Text style={[own.skipText, { color: theme.muted }]}>Skip</Text>
          </Pressable>
        </View>
        <ScrollView testID="welcome-pager" ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={swiped} {...(Platform.OS === "web" ? { onScroll: swiped, scrollEventThrottle: 32 } : {})} style={s.fill}>
          {WELCOME.map((w, i) => (
            <ScrollView key={w.title} style={{ width }} contentContainerStyle={own.page} accessibilityElementsHidden={i !== page} importantForAccessibility={i === page ? "auto" : "no-hide-descendants"}>
              <Illustration kind={w.drawing} theme={theme} />
              <View style={own.words}>
                <Title>{w.title}</Title>
                {w.lines.map((l) => <Line key={l}>{l}</Line>)}
                {i === WELCOME.length - 1 ? <InstallPanel /> : null}
              </View>
            </ScrollView>
          ))}
        </ScrollView>
        <View style={own.foot}>
          <View accessible accessibilityLabel={`Page ${page + 1} of ${WELCOME.length}`} style={own.dots}>
            {WELCOME.map((w, i) => <View key={w.title} style={[own.dot, i === page ? { width: 20, backgroundColor: theme.text } : { backgroundColor: theme.muted, opacity: 0.4 }]} />)}
          </View>
          <Button label={last ? "Get started" : "Next"} onPress={next} />
        </View>
      </View>
    </View>
  );
}

const own = StyleSheet.create({
  column: { width: 480, alignSelf: "center" },
  top: { alignItems: "flex-end", paddingHorizontal: 20 },
  skip: { paddingVertical: 10, paddingHorizontal: 4 },
  skipText: { fontSize: 14, fontWeight: "600" },
  page: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 20 },
  words: { marginTop: 28 },
  foot: { paddingHorizontal: 20, paddingTop: 12 },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginBottom: 16 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
