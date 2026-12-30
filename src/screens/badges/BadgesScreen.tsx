// The five badges and the last 8 weeks. All rules are src/streaks/ (docs/progress.md); this only draws.
import { router } from "expo-router";
import { useContext, useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { useSessionState } from "../../session/provider.tsx";
import type { StrengthSession } from "../../garmin/data/types.ts";
import { badges, firstSessionDate, hit, lastWeeks, sessionsUpTo, type Badge } from "../../streaks/index.ts";
import { ALL_HISTORY, formatDay, soFarText } from "../../today/index.ts";
import { Icon } from "../icons.tsx";
import { NEEDS_SIGN_IN, needsSets, usesKey } from "../keyLimits.ts";
import { useTheme } from "../theme.ts";
import { statusColor } from "../today/palette.ts";
import { withAlpha, type Theme } from "../tokens.ts";
import { BadgeGlyph } from "./BadgeGlyph.tsx";
import { ringArc } from "./ring.ts";
import { useAllSessions } from "./useAllSessions.ts";
import { PAGE_COLUMN } from "../layout.ts";
import { showDemoLabel } from "../../demo/clean.ts";

export const NO_SESSIONS_TEXT = "Log a strength workout on your watch, sync, and it counts here.";
const WEEKS = 8;
const shortDay = (date: string): string => formatDay(date).replace(/^\S+ /, "");

// One badge: earned with its date, or its count, percent and a bar filled exactly that far.
function BadgeRow({ theme, badge }: { theme: Theme; badge: Badge }) {
  const good = statusColor("good", theme);
  const detail = badge.earned ? shortDay(badge.date) : badge.text;
  const ring = badge.earned ? null : ringArc(badge.current / badge.target);
  const part = badge.earned ? 0 : Math.min(1, Math.max(0, badge.current / badge.target));
  return (
    <Pressable style={[s.card, { backgroundColor: theme.card, borderColor: theme.line }]} accessibilityRole="button" accessibilityHint="Shows the badge" onPress={() => { router.push({ pathname: "/badge/[key]", params: { key: badge.id } }); }}
      accessibilityLabel={`${badge.name}. ${ring === null ? `Earned ${detail}` : `In progress, ${detail.replace(" / ", " of ")}, ${ring.percent} percent`}`}>
      <View style={s.row}>
        <View testID={`glyph-${badge.id}`} style={[s.glyph, { borderColor: badge.earned ? good : theme.line, backgroundColor: badge.earned ? withAlpha(good, 0.1) : "transparent" }]}>
          <BadgeGlyph id={badge.id} color={badge.earned ? good : theme.muted} />
        </View>
        <View style={s.grow}>
          <Text style={[s.name, { color: theme.text }]}>{badge.name}</Text>
          <Text style={[s.line, { color: theme.muted }]}>{detail}</Text>
        </View>
        {ring === null ? (
          <View style={s.earned}>
            <Text style={[s.name, { color: good }]}>Earned</Text>
            <Icon name="tick" color={good} size={20} width={2.5} />
          </View>
        ) : <Text style={[s.name, { color: theme.text }]}>{`${ring.percent}%`}</Text>}
      </View>
      {ring === null ? null : (
        <>
          <View style={[s.track, { backgroundColor: theme.track }]}>
            <View testID={`fill-${badge.id}`} style={[s.fill, { backgroundColor: good, width: `${part * 100}%` }]} />
          </View>
          <Text style={[s.line, { color: theme.muted }]}>In progress</Text>
        </>
      )}
    </Pressable>
  );
}

type WeekState = "Met" | "Not met" | "In progress" | "No data";

function WeekHistory({ theme, sessions, today }: { theme: Theme; sessions: StrengthSession[]; today: string }) {
  const { first, weeks } = useMemo(() => ({ first: firstSessionDate(sessions)!, weeks: lastWeeks(sessions, today, WEEKS) }), [sessions, today]);
  return (
    <>
      <View style={s.history}>
        <Text style={[s.section, { color: theme.text }]} accessibilityRole="header">{`Last ${WEEKS} weeks`}</Text>
        <Text style={[s.line, { color: theme.muted }]}>A week counts with 3+ sessions.</Text>
      </View>
      <View style={s.weeks}>
        {weeks.map((w, i) => {
          const state: WeekState = hit(w) ? "Met" : i === weeks.length - 1 ? "In progress" : w.end < first ? "No data" : "Not met";
          const met = state === "Met";
          const color = statusColor(met ? "good" : "neutral", theme);
          const monday = shortDay(w.start);
          return (
            <View key={w.start} style={[s.week, { backgroundColor: theme.card, borderColor: theme.line }]} accessible accessibilityLabel={`Week of ${monday}: ${state}`}>
              <View style={[s.mark, { backgroundColor: withAlpha(color, 0.1) }]}>
                {met ? <Icon name="tick" color={color} size={16} width={2.5} /> : <Text style={[s.line, { color }]}>–</Text>}
              </View>
              <Text style={[s.monday, { color: theme.text }]}>{monday}</Text>
              <Text style={[s.line, { color }]}>{state}</Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

const goBack = (): void => { if (router.canGoBack()) router.back(); else router.replace("/"); };

// `onClose`: shown beside Home on a wide window, so there is nowhere to go back to.
export function BadgesScreen({ now = Date.now, onClose }: { now?: () => number; onClose?: () => void }) {
  const state = useSessionState();
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const { sessions, failed, today, waiting } = useAllSessions(now);
  const byKey = usesKey(state);
  const found = useMemo(() => (sessions === null ? null : { past: sessionsUpTo(sessions, today), list: badges(sessions, today) }), [sessions, today]);
  return (
    <ScrollView style={{ backgroundColor: theme.page }} contentContainerStyle={[s.screen, { paddingTop: (insets?.top ?? 0) + 14, paddingBottom: (insets?.bottom ?? 0) + 24 }]}>
      <View style={s.head}>
        <Pressable accessibilityRole="button" accessibilityLabel={onClose ? "Close" : "Back"} onPress={onClose ?? goBack} style={s.back} hitSlop={10}>
          <Text style={[s.backText, { color: theme.text }]}>{onClose ? "Close" : "‹ Progress"}</Text>
        </Pressable>
        {state.kind === "connected" && showDemoLabel(state.demo) ? <Text style={[s.line, { color: theme.muted }]}>Demo</Text> : null}
      </View>
      <View style={s.history}>
        <Text style={[s.title, { color: theme.text }]} accessibilityRole="header">Badges</Text>
        {found === null || waiting ? null : <Text style={[s.line, { color: theme.muted }]}>{`${found.list.filter((b) => b.earned).length} of ${found.list.length} earned`}</Text>}
      </View>
      {found === null ? <Text style={[s.note, { color: theme.muted }]}>{failed ? "The saved numbers could not be read." : "Loading…"}</Text> : waiting ? <Text style={[s.note, { color: theme.muted }]}>{soFarText(found.past.length, waiting, ALL_HISTORY)}</Text> : (
        <>
          {found.past.length > 0 ? null : <Text style={[s.note, { color: theme.muted }]}>{NO_SESSIONS_TEXT}</Text>}
          {found.list.map((b) => <BadgeRow key={b.id} theme={theme} badge={byKey && !b.earned && needsSets(b.id) ? { ...b, current: 0, text: NEEDS_SIGN_IN } : b} />)}
          {found.past.length > 0 ? <WeekHistory theme={theme} sessions={found.past} today={today} /> : null}
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  screen: { ...PAGE_COLUMN, gap: 12 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: 16 },
  back: { minHeight: 44, justifyContent: "center" },
  backText: { fontSize: 17, fontWeight: "700" },
  history: { marginHorizontal: 16, gap: 4 },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6 },
  section: { fontSize: 22, fontWeight: "700" },
  note: { fontSize: 15, marginHorizontal: 16 },
  card: { marginHorizontal: 16, borderWidth: 1, borderRadius: 18, padding: 16, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  glyph: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, gap: 2 },
  name: { fontSize: 17, fontWeight: "700" },
  line: { fontSize: 15, lineHeight: 21 },
  earned: { alignItems: "flex-end", gap: 4 },
  track: { height: 12, borderRadius: 6, overflow: "hidden" },
  fill: { height: 12, borderRadius: 6 },
  weeks: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8, marginHorizontal: 16 },
  week: { width: "23.5%", borderWidth: 1, borderRadius: 16, paddingVertical: 8, alignItems: "center" },
  mark: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  monday: { fontSize: 15, fontWeight: "700" },
});
