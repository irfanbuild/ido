// The detail behind a ring or tile: the picked day's value against its usual, the period's chart, what
// changed, what it came with and what you can influence. Reads only the cache; the words come from
// src/today/detail.ts.
import { router } from "expo-router";
import { useContext, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { addDays, localDateOf } from "../../garmin/data/dates.ts";
import type { DailySummary, StrengthSession } from "../../garmin/data/types.ts";
import { useSession, useSessionState } from "../../session/provider.tsx";
import { ALL_HISTORY, BASELINE_DAYS, BASELINE_READY_DAYS, chartSummary, DETAIL_TITLE, detailOn, formatDay, HISTORY_DAYS, learningText, PATTERN_READY_DAYS, periodAfter, periodAverage, periodName, PERIODS, rereadStep, seriesFor, signalReadyDays, TREND_READY_DAYS, type Detail, type DetailKey, type Filling, type Period, type PeriodId } from "../../today/index.ts";
import { DayScreen } from "../day/DayScreen.tsx";
import { Icon } from "../icons.tsx";
import { Card } from "../today/cards.tsx";
import { statusColor } from "../today/palette.ts";
import { TILE_ICONS } from "../today/TileGrid.tsx";
import { useTheme } from "../theme.ts";
import type { Theme } from "../tokens.ts";
import { useSwipe } from "../useSwipe.ts";
import { Chart } from "./Chart.tsx";
import { PAGE_COLUMN } from "../layout.ts";
import { showDemoLabel } from "../../demo/clean.ts";

export const NOTHING_STANDS_OUT = "Nothing stands out in your last 4 weeks.";
export const PICK_HINT = "Tap or drag to pick a day. Tap it again to open it.";
// The longest period, and the days before it that give its first days a usual.
const READ_DAYS = HISTORY_DAYS + BASELINE_DAYS;

const back = (): void => { if (router.canGoBack()) router.back(); else router.replace("/"); };

interface Loaded { summaries: DailySummary[]; sessions: StrengthSession[] }

// `onClose`: shown beside Home on a wide window, so there is nowhere to go back to, and the day view opens
// in the same pane.
export function SignalScreen({ signal, now = Date.now, onClose }: { signal: DetailKey; now?: () => number; onClose?: () => void }) {
  const session = useSession();
  const state = useSessionState();
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [periodId, setPeriodId] = useState<PeriodId>("week");
  const [picked, setPicked] = useState<string | null>(null); // null: the latest day
  const [dayOpen, setDayOpen] = useState<string | null>(null); // in the pane only
  const connected = state.kind === "connected";
  const syncedAt = state.kind === "connected" ? state.info.lastSyncAt : null;
  const today = localDateOf(now());
  const filling = state.kind === "connected" ? state.history : undefined;
  const filled = rereadStep(filling);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    session.readRange({ from: addDays(today, -READ_DAYS), to: today }).then((d) => { if (live) { setData(d); setFailed(false); } }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [session, connected, today, syncedAt, filled]);

  // Once per load: picking a day only reads from it. `today` stands for the clock.
  const series = useMemo(() => {
    if (data === null) return null;
    const strengthDays = new Set(data.sessions.flatMap((x) => (x.activity.startLocal ? [x.activity.startLocal.slice(0, 10)] : [])));
    return seriesFor(signal, data.summaries, strengthDays, now());
  }, [data, signal, today]);
  const detail = series && detailOn(series, picked);
  const period = PERIODS.find((p) => p.id === periodId)!;

  const openDay = (date: string): void => { if (onClose) setDayOpen(date); else router.push({ pathname: "/day", params: { date } }); };
  // The Day tab is the day view of the picked day, not a chart.
  const show = (next: Period): void => {
    if (next.id === "day") { if (detail) openDay(detail.day); return; }
    // A day the shorter period does not hold gives way to the latest.
    if (detail && !detail.points.slice(-next.days).some((p) => p.date === detail.day)) setPicked(null);
    setPeriodId(next.id);
  };
  const step = (by: 1 | -1): void => { const next = periodAfter(periodId, by); if (next) show(next); };
  const swipe = useSwipe(step);

  if (dayOpen !== null) return <DayScreen date={dayOpen} now={now} onClose={() => { setDayOpen(null); }} closeLabel="Back" />;
  return (
    <View style={[s.root, { backgroundColor: theme.page, paddingTop: insets?.top ?? 0 }]}>
      <View style={s.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={onClose ? "Close" : "Back"} onPress={onClose ?? back} style={s.side} hitSlop={8}>
          <Text style={[s.backText, { color: theme.text }]}>{onClose ? "Close" : "‹ Back"}</Text>
        </Pressable>
        <View style={s.name}>
          <Icon name={TILE_ICONS[signal]} color={theme.muted} size={20} />
          <Text style={[s.heading, { color: theme.text }]} accessibilityRole="header">{DETAIL_TITLE[signal]}</Text>
        </View>
        <View style={s.side}>{state.kind === "connected" && showDemoLabel(state.demo) ? <Text style={[s.demo, { color: theme.muted }]}>Demo</Text> : null}</View>
      </View>
      <View style={s.root} testID="periods-swipe" {...swipe}>
        <ScrollView contentContainerStyle={[s.screen, { paddingBottom: (insets?.bottom ?? 0) + 24 }]}>
          {detail === null ? (
            <Card theme={theme}><Text style={[s.body, { color: theme.body }]}>{failed ? "The saved numbers could not be read." : data === null ? "Loading…" : learningText(filling, BASELINE_READY_DAYS) ?? "Not enough history yet. Wear your watch overnight, then sync."}</Text></Card>
          ) : <Sections theme={theme} detail={detail} period={period} show={show} step={step} pick={setPicked} openDay={openDay} filling={filling} today={today} />}
        </ScrollView>
      </View>
    </View>
  );
}

// The signal whose usual each screen shows; steps and readiness have none.
const SIGNAL = { sleep: "sleep", charge: "bodyBattery", stress: "stress", hrv: "hrv", rhr: "restingHeartRate" } as const;

interface SectionProps {
  theme: Theme; detail: Detail; period: Period; show: (p: Period) => void; step: (by: 1 | -1) => void;
  pick: (date: string) => void; openDay: (date: string) => void; filling: Filling | undefined; today: string;
}

function Sections({ theme, detail, period, show, step, pick, openDay, filling, today }: SectionProps) {
  const color = statusColor(detail.level, theme);
  // Room for value, verdict, range, a one line reason and the day, so the chart mostly stays under the finger while
  // days are picked. A two line reason (HRV, resting heart rate on an off day) grows the header and moves the chart
  // a little; kept that way so a good day has no large empty gap above the period switch.
  const headerRoom = 136 * useWindowDimensions().fontScale;
  const muted = { color: theme.muted };
  const title = (text: string) => <Text style={[s.section, { color: theme.text }]} accessibilityRole="header">{text}</Text>;
  const signal = detail.key === "steps" || detail.key === "readiness" ? null : SIGNAL[detail.key];
  const noUsual = detail.key !== "readiness" && detail.band === null && detail.average === null;
  const learning = noUsual ? learningText(filling, signal === null ? BASELINE_READY_DAYS : signalReadyDays(signal)) : null;
  const trend = period.days > 28 ? learningText(filling, ALL_HISTORY) : period.days > 7 ? learningText(filling, TREND_READY_DAYS) : null;
  const patterns = learningText(filling, PATTERN_READY_DAYS);
  const context = learning === null ? detail.notes : [learning];
  const reason = learning === null ? detail.reason : "";
  const date = detail.label ? `${detail.label} · ${formatDay(detail.day)}` : formatDay(detail.day);
  // These hold still while days are picked, so the chart is not rebuilt for a selection.
  const points = useMemo(() => detail.points.slice(-period.days), [detail.points, period.days]);
  const average = useMemo(() => periodAverage(detail, period.days, today), [detail.points, period.days, today]);
  const summary = useMemo(() => chartSummary(detail, period.days), [detail.points, period.days]);
  const selected = points.findIndex((p) => p.date === detail.day);
  const legend = points.some((p) => p.band) ? "Shaded: your typical range, day by day." : points.some((p) => p.average !== null) ? "Dashed: your 14-day average, day by day." : "";
  const value = [detail.valueText, detail.unit].filter(Boolean).join(" ");
  const arrow = (by: 1 | -1) => {
    const next = periodAfter(period.id, by);
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={by === 1 ? "Next period" : "Previous period"} accessibilityState={{ disabled: next === null }}
        disabled={next === null} onPress={() => { step(by); }} style={s.arrow}>
        <Text style={[s.arrowText, { color: next === null ? theme.line : theme.text }]}>{by === 1 ? "›" : "‹"}</Text>
      </Pressable>
    );
  };
  return (
    <>
      <View testID="detail-header" style={[s.summary, { minHeight: headerRoom }]} accessible accessibilityLiveRegion="polite" accessibilityLabel={[detail.title, value, detail.verdict, detail.range, reason, date].filter((x) => x !== "").map((x) => x.replace(/\.$/, "")).join(". ")}>
        <Text style={[s.value, { color: theme.text }]}>{detail.valueText}{detail.unit === "" ? "" : <Text style={[s.unit, muted]}>{` ${detail.unit}`}</Text>}</Text>
        {detail.verdict === "" ? null : <Text style={[s.delta, { color }]}>{detail.verdict}</Text>}
        {detail.range === "" ? null : <Text style={[s.line, s.centred, muted]}>{detail.range}</Text>}
        {reason === "" ? null : <Text style={[s.line, s.centred, { color: theme.body }]}>{reason}</Text>}
        <Text style={[s.line, muted]}>{date}</Text>
      </View>

      <View style={[s.tabs, { backgroundColor: theme.track }]} accessibilityRole="tablist">
        {PERIODS.map((p) => {
          // Day leaves the chart for the day view: a link, never the selected tab.
          const link = p.id === "day";
          const on = p.id === period.id;
          return (
            <Pressable key={p.id} accessibilityRole={link ? "link" : "tab"} {...(link ? { accessibilityHint: "Opens the day view" } : { accessibilityState: { selected: on } })}
              onPress={() => { show(p); }} style={[s.tab, on && { backgroundColor: theme.cardOn }]}>
              <Text style={[s.tabText, { color: link ? theme.sleep : on ? theme.text : theme.muted }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{link ? `${p.name} ›` : p.name}</Text>
            </Pressable>
          );
        })}
      </View>

      <Card theme={theme}>
        <View style={s.range}>
          {arrow(-1)}
          <Text style={[s.rangeText, muted]}>{`${formatDay(points[0]!.date).slice(4)} to ${formatDay(detail.latest).slice(4)}`}</Text>
          {arrow(1)}
        </View>
        {trend !== null ? <Text style={[s.body, { color: theme.body }]}>{trend}</Text> : (
          <>
            <Chart theme={theme} points={points} selected={selected} label={summary}
              spokenValue={[formatDay(detail.day), value, detail.delta].filter((x) => x !== "").join(", ")} onSelect={pick} onOpen={openDay} />
            {average === null ? null : (
              <Text style={[s.average, { color: theme.text }]} accessibilityLabel={[`Last ${periodName(period.days)}`, average.text, average.words].filter((x) => x !== "").join(". ")}>
                {average.text}{average.words === "" ? "" : <Text style={{ color: average.level === "neutral" ? theme.muted : statusColor(average.level, theme) }}>{`\n${average.words}`}</Text>}
              </Text>
            )}
            <Text style={[s.line, muted]}>{[legend, PICK_HINT].filter(Boolean).join(" ")}</Text>
          </>
        )}
      </Card>

      {context.length === 0 ? null : (
        <>
          {title("What changed")}
          <Card theme={theme}>{context.map((line) => <Text key={line} style={[s.body, { color: theme.body }]}>{line}</Text>)}</Card>
        </>
      )}
      {detail.key === "readiness" ? null : (
        <>
          {title("What it came with")}
          <Card theme={theme}>
            {patterns !== null ? <Text style={[s.body, { color: theme.body }]}>{patterns}</Text> : (
              <>
                {detail.followed === null ? null : <Text style={[s.body, s.strong, { color: theme.text }]}>{detail.followed}</Text>}
                {detail.associations.length === 0
                  ? <Text style={[s.body, { color: theme.body }]}>{detail.day === detail.latest ? NOTHING_STANDS_OUT : `Nothing stands out in the 4 weeks up to ${formatDay(detail.day)}.`}</Text>
                  : detail.associations.map((a) => <Text key={a.factor} style={[s.body, { color: theme.body }]}>{a.text}</Text>)}
              </>
            )}
          </Card>
        </>
      )}
      {patterns !== null || detail.influence === null ? null : (
        <>
          {title("What you can influence")}
          <Card theme={theme}><Text style={[s.body, { color: theme.body }]}>{detail.influence}</Text></Card>
        </>
      )}
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  header: { ...PAGE_COLUMN, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 8 },
  side: { minWidth: 64, minHeight: 44, justifyContent: "center" },
  backText: { fontSize: 15, fontWeight: "600" },
  name: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  heading: { flexShrink: 1, fontSize: 17, fontWeight: "700" },
  demo: { fontSize: 15, fontWeight: "700", textAlign: "right" },
  screen: { ...PAGE_COLUMN, gap: 10, paddingTop: 4 },
  summary: { alignItems: "center", paddingHorizontal: 16, gap: 2 },
  value: { fontSize: 40, fontWeight: "700", letterSpacing: -1 },
  centred: { textAlign: "center" },
  unit: { fontSize: 17, fontWeight: "600", letterSpacing: 0 },
  delta: { fontSize: 17, fontWeight: "600", textAlign: "center" },
  line: { fontSize: 15, lineHeight: 21 },
  tabs: { flexDirection: "row", marginHorizontal: 12, borderRadius: 999, padding: 3 },
  tab: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  tabText: { fontSize: 15, fontWeight: "700" },
  range: { flexDirection: "row", alignItems: "center" },
  rangeText: { flex: 1, textAlign: "center", fontSize: 15 },
  arrow: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  arrowText: { fontSize: 24, fontWeight: "700" },
  average: { fontSize: 16, lineHeight: 23, fontWeight: "600", marginTop: 6 },
  section: { fontSize: 17, fontWeight: "700", marginHorizontal: 16, marginTop: 6 },
  body: { fontSize: 15, lineHeight: 21 },
  strong: { fontWeight: "600" },
});
