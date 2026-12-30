// One badge, from its row: the rule, how far it is and when it is on track, or when it was earned and
// with which session. All words and numbers are src/streaks/ (docs/progress.md).
import { router } from "expo-router";
import { useContext, useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { useSessionState } from "../../session/provider.tsx";
import { badgeStory, sessionsUpTo, type BadgeId } from "../../streaks/index.ts";
import { ALL_HISTORY, formatDay, soFarText } from "../../today/index.ts";
import { NEEDS_SIGN_IN, needsSets, usesKey } from "../keyLimits.ts";
import { useTheme } from "../theme.ts";
import { Card } from "../today/cards.tsx";
import { BadgeGlyph } from "./BadgeGlyph.tsx";
import { BadgeRing } from "./BadgeRing.tsx";
import { useAllSessions } from "./useAllSessions.ts";
import { NARROW_COLUMN } from "../layout.ts";

const goBack = (): void => { if (router.canGoBack()) router.back(); else router.replace("/badges"); };

export const NOT_FOUND_TEXT = "There is no badge by that name.";

export function BadgeNotFound() {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  return (
    <View style={{ flex: 1, backgroundColor: theme.page, paddingTop: (insets?.top ?? 0) + 14, gap: 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={goBack} style={s.back} hitSlop={10}>
        <Text style={[s.backText, { color: theme.text }]}>‹ Badges</Text>
      </Pressable>
      <Text style={[s.note, { color: theme.muted }]}>{NOT_FOUND_TEXT}</Text>
    </View>
  );
}

export function BadgeScreen({ id, now = Date.now }: { id: BadgeId; now?: () => number }) {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const { sessions, failed, today, waiting } = useAllSessions(now);
  const story = useMemo(() => (sessions === null ? null : badgeStory(sessions, id, today)), [sessions, id, today]);
  const muted = { color: theme.muted };
  const unavailable = usesKey(useSessionState()) && needsSets(id); // no strength sets to judge it by
  if (sessions !== null && story === null) return <BadgeNotFound />;
  const section = (text: string) => <Text style={[s.section, { color: theme.text }]} accessibilityRole="header">{text}</Text>;
  return (
    <ScrollView style={{ backgroundColor: theme.page }} contentContainerStyle={[s.screen, { paddingTop: (insets?.top ?? 0) + 14, paddingBottom: (insets?.bottom ?? 0) + 24 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={goBack} style={s.back} hitSlop={10}>
        <Text style={[s.backText, { color: theme.text }]}>‹ Badges</Text>
      </Pressable>
      {story === null ? <Text style={[s.note, muted]}>{failed ? "The saved numbers could not be read." : "Loading…"}</Text> : (
        <>
          <View style={s.head}>
            <View style={[s.glyph, { borderColor: story.badge.earned && !waiting ? theme.good : theme.line }]}>
              <BadgeGlyph id={id} color={story.badge.earned && !waiting ? theme.good : theme.muted} size={40} />
            </View>
            <Text style={[s.title, { color: theme.text }]} accessibilityRole="header">{story.badge.name}</Text>
          </View>
          <Card theme={theme}>
            {section("How to earn it")}
            <Text style={[s.body, { color: theme.body }]}>{story.rule}</Text>
          </Card>
          {waiting ? <Text style={[s.note, muted]}>{soFarText(sessionsUpTo(sessions!, today).length, waiting, ALL_HISTORY)}</Text> : story.badge.earned ? (
            <Card theme={theme}>
              {section(`Earned ${formatDay(story.badge.date)}`)}
              {"session" in story && story.session ? (
                <Text style={[s.body, { color: theme.body }]}>{`Workout: ${[story.session.name, formatDay(story.session.date), story.session.detail].filter(Boolean).join(", ")}.`}</Text>
              ) : null}
            </Card>
          ) : unavailable ? (
            <Card theme={theme}>
              {section("Progress")}
              <Text style={[s.body, { color: theme.body }]}>{`${NEEDS_SIGN_IN}. A Personal API key does not include strength sets.`}</Text>
            </Card>
          ) : "outlook" in story ? (
            <>
              <Card theme={theme} spoken={`Progress, ${story.badge.text.replace(" / ", " of ")}`}>
                {section("Progress")}
                <View style={s.progress}>
                  <BadgeRing theme={theme} part={story.badge.current / story.badge.target} size={96} />
                  <Text style={[s.fraction, { color: theme.text }]}>{story.badge.text.replace(" / ", " of ")}</Text>
                </View>
              </Card>
              <Card theme={theme} spoken={story.outlook}>
                {section("On track")}
                <Text style={[s.body, { color: theme.body }]}>{story.outlook}</Text>
              </Card>
            </>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  screen: { ...NARROW_COLUMN, gap: 12 },
  back: { alignSelf: "flex-start", marginHorizontal: 16, minHeight: 44, justifyContent: "center" },
  backText: { fontSize: 17, fontWeight: "700" },
  head: { alignItems: "center", gap: 10, paddingVertical: 8 },
  glyph: { width: 76, height: 76, borderRadius: 38, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.5, textAlign: "center" },
  note: { fontSize: 15, marginHorizontal: 16 },
  section: { fontSize: 15, fontWeight: "700" },
  body: { fontSize: 15, lineHeight: 21 },
  progress: { flexDirection: "row", alignItems: "center", gap: 18 },
  fraction: { flex: 1, fontSize: 20, fontWeight: "700" },
});
