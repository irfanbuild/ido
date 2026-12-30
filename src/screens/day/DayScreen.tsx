// One day: its numbers against the usual of that day, the night's times and its activities. Behind the My
// Day tile (the day Home shows) and behind a day picked on a chart. Previous and next, or a swipe, move a
// day at a time. Reads only the cache.
import { router } from "expo-router";
import { useContext, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { addDays, localDateOf } from "../../garmin/data/dates.ts";
import type { Activity, DailySummary, StrengthSession } from "../../garmin/data/types.ts";
import { useSession, useSessionState } from "../../session/provider.tsx";
import { activityRows, BASELINE_DAYS, dayRows, evaluateToday, formatDay, HISTORY_DAYS, nightText, rereadStep, type DayRow } from "../../today/index.ts";
import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.ts";
import type { Theme } from "../tokens.ts";
import { Activities, Card } from "../today/cards.tsx";
import { statusColor } from "../today/palette.ts";
import { TILE_ICONS } from "../today/TileGrid.tsx";
import { useSwipe } from "../useSwipe.ts";
import { NARROW_COLUMN } from "../layout.ts";

const READ_DAYS = HISTORY_DAYS + BASELINE_DAYS; // as the detail screen
const back = (): void => { if (router.canGoBack()) router.back(); else router.replace("/"); };

interface Loaded { summaries: DailySummary[]; activities: Activity[]; sessions: StrengthSession[] }

// `date`: the day asked for; without one, the day Home shows. `onClose`: shown in the pane beside Home.
export function DayScreen({ date, now = Date.now, onClose, closeLabel = "Close" }: { date?: string; now?: () => number; onClose?: () => void; closeLabel?: string }) {
  const session = useSession();
  const state = useSessionState();
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [moved, setMoved] = useState<string | null>(null);
  const connected = state.kind === "connected";
  const syncedAt = state.kind === "connected" ? state.info.lastSyncAt : null;
  const filled = rereadStep(state.kind === "connected" ? state.history : undefined);
  const today = localDateOf(now());
  useEffect(() => {
    if (!connected) return;
    let live = true;
    session.readRange({ from: addDays(today, -READ_DAYS), to: today }).then((d) => { if (live) { setData(d); setFailed(false); } }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [session, connected, today, syncedAt, filled]);
  const view = data === null ? null : evaluateToday(data.summaries, now());
  const shown = moved ?? date ?? view?.shown ?? today;
  const first = data?.summaries.reduce((min, x) => (x.date < min ? x.date : min), today) ?? today;
  const step = (by: 1 | -1): void => {
    const next = addDays(shown, by);
    if (data !== null && next >= first && next <= today) setMoved(next);
  };
  const swipe = useSwipe(step);
  const arrow = (by: 1 | -1) => {
    const off = by === 1 ? shown >= today : shown <= first;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={by === 1 ? "Next day" : "Previous day"} accessibilityState={{ disabled: off }} disabled={off} onPress={() => { step(by); }} style={s.arrow}>
        <Text style={[s.arrowText, { color: off ? theme.line : theme.text }]}>{by === 1 ? "›" : "‹"}</Text>
      </Pressable>
    );
  };
  const rows = data === null ? [] : dayRows(data.summaries, shown, today);
  const night = data === null ? null : nightText(data.summaries, shown);
  // "Yesterday's data" and the like belong to the day Home shows, not to one that was asked for.
  const label = date === undefined && moved === null ? view?.label : null;
  return (
    <View style={[s.root, { backgroundColor: theme.page, paddingTop: insets?.top ?? 0 }]}>
      <View style={s.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={onClose ? closeLabel : "Back"} onPress={onClose ?? back} style={s.side} hitSlop={8}>
          <Text style={[s.backText, { color: theme.text }]}>{onClose ? closeLabel : "‹ Back"}</Text>
        </Pressable>
        <Text style={[s.heading, { color: theme.text }]} accessibilityRole="header">{date === undefined ? "My Day" : "Day"}</Text>
        <View style={s.side} />
      </View>
      <View style={s.root} testID="days-swipe" {...swipe}>
        <ScrollView contentContainerStyle={[s.screen, { paddingBottom: (insets?.bottom ?? 0) + 24 }]}>
          {data === null ? <Card theme={theme}><Text style={[s.backText, { color: theme.body }]}>{failed ? "The saved numbers could not be read." : "Loading…"}</Text></Card> : (
            <>
              <View style={s.dates}>
                {arrow(-1)}
                <Text style={[s.date, { color: theme.text }]} accessibilityLiveRegion="polite">{label ? `${label} · ${formatDay(shown)}` : formatDay(shown)}</Text>
                {arrow(1)}
              </View>
              {rows.length === 0 ? null : <Card theme={theme}>{rows.map((r, i) => <Row key={r.key} row={r} theme={theme} first={i === 0} />)}{night === null ? null : <Text style={[s.night, { color: theme.muted }]}>{night}</Text>}</Card>}
              <Activities theme={theme} earlier={shown !== today} rows={activityRows(shown, data.activities, data.sessions)} />
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

function Row({ row, theme, first }: { row: DayRow; theme: Theme; first: boolean }) {
  return (
    <View testID={`day-${row.key}`} style={[s.row, !first && { borderTopWidth: 1, borderColor: theme.line }]} accessible
      accessibilityLabel={[row.name, [row.value, row.unit].filter(Boolean).join(" "), row.words].filter((x) => x !== "").join(". ")}>
      <View style={s.line}>
        <Icon name={TILE_ICONS[row.key]} color={theme.muted} size={20} />
        <Text style={[s.name, { color: theme.text }]}>{row.name}</Text>
        <Text style={[s.value, { color: theme.text }]}>{row.value}{row.unit === "" ? "" : <Text style={[s.unit, { color: theme.muted }]}>{` ${row.unit}`}</Text>}</Text>
      </View>
      {/* The whole width, so the range stays on one line. */}
      {row.words === "" ? null : <Text style={[s.words, { color: statusColor(row.level, theme) }]}>{row.words}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  header: { ...NARROW_COLUMN, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 8 },
  side: { minWidth: 64, minHeight: 44, justifyContent: "center" },
  backText: { fontSize: 15, fontWeight: "600" },
  heading: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "700" },
  screen: { ...NARROW_COLUMN, gap: 10, paddingTop: 4 },
  dates: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12 },
  date: { flex: 1, fontSize: 17, fontWeight: "600", textAlign: "center" },
  arrow: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  arrowText: { fontSize: 24, fontWeight: "700" },
  row: { gap: 2, paddingVertical: 8 },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  name: { flex: 1, fontSize: 15, fontWeight: "700" },
  words: { fontSize: 15, fontWeight: "600" },
  value: { fontSize: 20, fontWeight: "700" },
  unit: { fontSize: 15, fontWeight: "600" },
  night: { fontSize: 15, lineHeight: 21, marginTop: 4 },
});
