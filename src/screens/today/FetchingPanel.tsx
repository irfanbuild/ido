// "Fetching your data": the first sync's progress, at the top of Today. A title with the day count and a
// bar, one row per group of data (waiting, loading, done or failed with its reason), and the calm slow line
// so it never looks dead. When the last day is in it says "Up to date" and fades; a stopped run stays, with
// a way to try again.
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import type { DayCard, FirstSync } from "../../session/session.ts";
import { FAILED_TITLE, FETCHING_TITLE, fetchingRows, fmtMinutes, fmtNumber, formatDay, UP_TO_DATE_MS, UP_TO_DATE_TEXT, type MetricRow } from "../../today/index.ts";
import { Icon } from "../icons.tsx";
import { SlowLine } from "../login/ui.tsx";
import { useTheme } from "../theme.ts";
import type { Theme } from "../tokens.ts";

const FADE_MS = 500;

function Mark({ state, theme }: { state: MetricRow["state"]; theme: Theme }) {
  if (state === "loading") return <ActivityIndicator size="small" color={theme.muted} />;
  if (state === "done") return <Icon name="tick" color={theme.charge} size={18} width={3} />;
  if (state === "failed") return <Text style={[s.cross, { color: theme.error }]}>!</Text>;
  return <View style={[s.hollow, { borderColor: theme.muted }]} />;
}

function Row({ row, theme }: { row: MetricRow; theme: Theme }) {
  const quiet = row.state === "waiting";
  return (
    <View testID={`fetch-${row.key}`} accessible accessibilityLabel={`${row.label}: ${row.detail}`} style={s.row}>
      <View style={s.mark}><Mark state={row.state} theme={theme} /></View>
      <Text style={[s.label, { color: quiet ? theme.muted : theme.text }]}>{row.label}</Text>
      <Text style={[s.detail, { color: row.state === "failed" ? theme.error : theme.muted }]}>{row.detail}</Text>
    </View>
  );
}

// Five across when the panel is wide enough to give each room, otherwise three, then two. A card is never
// narrower than about 100 points, so the sleep time and the steps stay at a size that needs no squinting.
export const cardsPerRow = (windowWidth: number): number => (windowWidth >= 600 ? 5 : 3);

// One of the newest days: its weekday and date, then its sleep and its steps once it has landed.
function Card({ card, theme, perRow, stopped }: { card: DayCard; theme: Theme; perRow: number; stopped: boolean }) {
  const [weekday = "", date = ""] = formatDay(card.date).split(" ");
  // A day not in yet is still coming while the pass runs, and not fetched once it has stopped.
  const waiting = stopped ? "–" : "…";
  const sleep = !card.loaded ? waiting : card.sleepSeconds === null ? "none" : fmtMinutes(card.sleepSeconds / 60);
  const steps = !card.loaded ? waiting : card.steps === null ? "none" : fmtNumber(card.steps);
  const spoken = card.loaded ? `${formatDay(card.date)}: sleep ${sleep}, steps ${steps}` : `${formatDay(card.date)}: ${stopped ? "not fetched yet" : "still loading"}`;
  return (
    <View testID={card.loaded ? "day-in" : "day-waiting"} accessible accessibilityLabel={spoken}
      style={[s.card, { flexBasis: perRow === 5 ? "18.5%" : "31%", borderColor: card.loaded ? theme.charge : theme.line }]}>
      <Text style={[s.weekday, { color: theme.muted }]}>{weekday}</Text>
      <Text style={[s.date, { color: card.loaded ? theme.text : theme.muted }]}>{date}</Text>
      <Text style={[s.sleep, { color: card.loaded ? theme.sleep : theme.muted }]}>{sleep}</Text>
      <Text style={[s.steps, { color: card.loaded ? theme.body : theme.muted }]}>{steps}</Text>
    </View>
  );
}

export function FetchingPanel({ progress, error, onRetry }: { progress: FirstSync | undefined; error?: unknown; onRetry: () => void }) {
  const theme = useTheme();
  const perRow = cardsPerRow(useWindowDimensions().width);
  const running = progress !== undefined && progress.failed !== true;
  const [upToDate, setUpToDate] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;
  const was = useRef(false);
  // The run that was going has ended well: say so for a moment, then let the panel go. The fade is cut short
  // if the panel goes away first, so no timer outlives the screen.
  const fading = useRef<Animated.CompositeAnimation>(undefined);
  useEffect(() => () => { fading.current?.stop(); }, []);
  useEffect(() => {
    // Only when nothing is wrong: a later step that failed says so under the hero instead.
    if (was.current && progress === undefined && error === undefined) {
      setUpToDate(true);
      fade.setValue(1);
      fading.current = Animated.sequence([Animated.delay(UP_TO_DATE_MS), Animated.timing(fade, { toValue: 0, duration: FADE_MS, easing: Easing.linear, useNativeDriver: false })]);
      fading.current.start(({ finished }) => { if (finished) setUpToDate(false); });
    }
    was.current = running;
  }, [progress, running, fade, error]);

  if (progress === undefined) {
    return upToDate ? (
      <Animated.View testID="fetching-done" accessibilityLiveRegion="polite" style={[s.wrap, { opacity: fade }]}>
        <View style={[s.panel, s.doneBar, { backgroundColor: theme.card, borderColor: theme.line }]}>
          <Icon name="tick" color={theme.charge} size={18} width={3} />
          <Text style={[s.title, { color: theme.text }]}>{UP_TO_DATE_TEXT}</Text>
        </View>
      </Animated.View>
    ) : null;
  }
  const failed = progress.failed === true;
  const share = progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0;
  const rows = fetchingRows(progress, error);
  return (
    <View style={s.wrap}>
    <View testID="fetching-panel" style={[s.panel, { backgroundColor: theme.card, borderColor: theme.line }]}>
      <View style={s.head}>
        {/* A live region from the first moment, so the change to "Could not finish fetching" is read out once. */}
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[s.title, { color: theme.text }]}>{failed ? FAILED_TITLE : FETCHING_TITLE}</Text>
        <Text style={[s.count, { color: theme.muted }]}>{`${progress.done} of ${progress.total} days`}</Text>
      </View>
      <View accessible accessibilityRole="progressbar" accessibilityLabel={`${progress.done} of ${progress.total} days`} accessibilityValue={{ min: 0, max: progress.total, now: progress.done }} style={[s.track, { backgroundColor: theme.track }]}>
        <View style={[s.fill, { backgroundColor: failed ? theme.error : theme.charge, width: `${share * 100}%` }]} />
      </View>
      <View style={s.rows}>
        {rows.map((r) => <Row key={r.key} row={r} theme={theme} />)}
        {/* Inside the rows, so its empty state adds no gap of its own. */}
        {failed ? null : <SlowLine step={`fetch-${progress.done}`} long />}
      </View>
      <View style={s.cards}>{progress.cards.map((c) => <Card key={c.date} card={c} theme={theme} perRow={perRow} stopped={failed} />)}</View>
      <Text style={[s.caption, { color: theme.muted }]}>Each day shows your sleep, then your steps.</Text>
      {failed ? (
        <Pressable accessibilityRole="button" onPress={onRetry} style={[s.retry, { backgroundColor: theme.buttonBg }]}>
          <Text style={[s.retryText, { color: theme.buttonText }]}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
    </View>
  );
}

const s = StyleSheet.create({
  // The full width less the page margin on a phone; centred and capped on a wide window. The room under it
  // keeps the rings, which rise over the hero's edge, clear of it.
  wrap: { paddingHorizontal: 12, alignItems: "center", marginBottom: 16 },
  panel: { width: "100%", maxWidth: 560, borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 },
  doneBar: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12 },
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  title: { fontSize: 19, fontWeight: "700", flexShrink: 1 },
  count: { fontSize: 15, fontWeight: "600" },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  fill: { height: 4 },
  rows: { gap: 2 },
  cards: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  card: { flexGrow: 0, borderWidth: 1, borderRadius: 14, alignItems: "center", paddingVertical: 10, paddingHorizontal: 4, gap: 2 },
  weekday: { fontSize: 13, fontWeight: "700" },
  date: { fontSize: 17, fontWeight: "700", marginBottom: 4 },
  sleep: { fontSize: 17, fontWeight: "700", textAlign: "center" },
  steps: { fontSize: 15, fontWeight: "600", textAlign: "center" },
  caption: { fontSize: 13, lineHeight: 19, textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 36 },
  mark: { width: 22, height: 22, alignItems: "center", justifyContent: "center" },
  hollow: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, opacity: 0.6 },
  cross: { fontSize: 17, fontWeight: "800" },
  label: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22, fontWeight: "600" },
  detail: { fontSize: 15, lineHeight: 20, textAlign: "right", flexShrink: 1, maxWidth: "45%" },
  retry: { alignSelf: "stretch", minHeight: 44, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  retryText: { fontSize: 15, fontWeight: "700" },
});
