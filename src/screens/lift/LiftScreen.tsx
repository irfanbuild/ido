// One lift, opened from its Progress card: the card's numbers, top set weight over the range and every
// session. Reads only the cache; the arithmetic is in src/strength/ (rules in docs/progress.md).
import { router } from "expo-router";
import { useContext, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { localDateOf } from "../../garmin/data/dates.ts";
import type { StrengthSession } from "../../garmin/data/types.ts";
import { useSession, useSessionState } from "../../session/provider.tsx";
import { displayName, fmtKg, liftHistory, RANGE_DAYS, rangeEnding, summarize, type LiftSession } from "../../strength/index.ts";
import { learningText, rereadStep, soFarText } from "../../today/index.ts";
import { trendColor, trendText } from "../progress/LiftCard.tsx";
import { RangeToggle } from "../progress/RangeToggle.tsx";
import { useRange } from "../progress/useRange.ts";
import { useTheme } from "../theme.ts";
import { Card } from "../today/cards.tsx";
import type { Theme } from "../tokens.ts";
import { LiftChart, shortDay } from "./LiftChart.tsx";
import { PAGE_COLUMN } from "../layout.ts";
import { showDemoLabel } from "../../demo/clean.ts";

export const NO_LIFT_SESSIONS_TEXT = "No session with a weight for this lift in this range.";
export const NO_USUAL_TEXT = "No usual range yet";

// 1240 as "1,240": Hermes has no dependable toLocaleString.
const thousands = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ",");
const goBack = (): void => { if (router.canGoBack()) router.back(); else router.replace("/progress"); };

function SessionRow({ theme, session, selected, select }: { theme: Theme; session: LiftSession; selected: boolean; select: () => void }) {
  const top = `${fmtKg(session.weightKg)} kg${session.reps === null ? "" : ` × ${session.reps}`}`;
  const noReps = session.reps === null;
  const volume = session.volumeKg > 0 ? `${thousands(session.volumeKg)} kg` : "No data";
  const sets = `${session.sets} ${session.sets === 1 ? "set" : "sets"}`;
  const spoken = `${shortDay(session.date)}, top set ${fmtKg(session.weightKg)} kilograms${noReps ? ", reps no data" : ` for ${session.reps} reps`}, ${sets}, volume ${volume.replace(" kg", " kilograms")}${session.pr ? ", PR" : ""}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} accessibilityState={{ selected }} onPress={select} style={[s.row, { borderTopColor: theme.line }, selected && { backgroundColor: theme.track }]}>
      <View style={s.date}>
        <Text style={[s.strong, { color: theme.text }]}>{shortDay(session.date)}</Text>
        {session.pr ? <Text style={[s.strong, { color: theme.good }]}>PR</Text> : null}
      </View>
      <View style={s.top}>
        <Text style={[s.strong, s.centred, { color: theme.text }]}>{top}</Text>
        {noReps ? <Text style={[s.cell, s.centred, { color: theme.muted }]}>Reps: No data</Text> : null}
      </View>
      <View style={s.volume}>
        <Text style={[s.cell, { color: theme.text }]}>{volume}</Text>
        <Text style={[s.cell, { color: theme.muted }]}>{sets}</Text>
      </View>
    </Pressable>
  );
}

// `onClose`: shown beside Progress on a wide window, so there is nowhere to go back to.
export function LiftScreen({ exerciseKey, now = Date.now, onClose }: { exerciseKey: string; now?: () => number; onClose?: () => void }) {
  const session = useSession();
  const state = useSessionState();
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const [choice, pick] = useRange();
  const [history, setHistory] = useState<StrengthSession[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const connected = state.kind === "connected";
  const today = localDateOf(now());
  const syncedAt = state.kind === "connected" ? state.info.lastSyncAt : null;
  const filling = state.kind === "connected" ? state.history : undefined;
  const filled = rereadStep(filling);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    session.strengthSessions({ from: "0000-01-01", to: today }).then((x) => { if (live) { setHistory(x); setFailed(false); } }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [session, connected, today, syncedAt, filled]);

  const found = useMemo(() => {
    if (history === null) return null;
    const range = rangeEnding(today, choice);
    const p = summarize(history, range);
    return { range, inRange: p.sessionCount, lift: p.lifts.find((l) => l.key === exerciseKey), sessions: liftHistory(history, exerciseKey, range) };
  }, [history, today, choice, exerciseKey]);
  const waiting = learningText(filling, RANGE_DAYS[choice]) === null ? null : filling!;
  const muted = { color: theme.muted };
  const last = found?.sessions.at(-1), previous = found?.sessions.at(-2);
  const lastDown = last !== undefined && previous !== undefined && last.weightKg < previous.weightKg;
  return (
    <View style={[s.root, { backgroundColor: theme.page, paddingTop: insets?.top ?? 0 }]}>
      <ScrollView contentContainerStyle={[s.screen, { paddingBottom: (insets?.bottom ?? 0) + 24 }]}>
        <View style={s.head}>
          {onClose ? <Text style={[s.strong, muted]}>Lift detail</Text> : (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={goBack} style={s.tap} hitSlop={10}>
              <Text style={[s.back, { color: theme.text }]}>‹ Progress</Text>
            </Pressable>
          )}
          {onClose ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={[s.tap, s.close]}>
              <Text style={[s.cross, { color: theme.text }]}>×</Text>
            </Pressable>
          ) : state.kind === "connected" && showDemoLabel(state.demo) ? <Text style={[s.cell, muted]}>Demo</Text> : null}
        </View>
        <Text style={[s.title, { color: theme.text }]} accessibilityRole="header">{displayName(exerciseKey)}</Text>
        <RangeToggle theme={theme} choice={choice} pick={pick} />
        {found === null ? <Text style={[s.note, muted]}>{failed ? "The saved numbers could not be read." : "Loading…"}</Text> : waiting ? <Text style={[s.note, muted]}>{soFarText(found.inRange, waiting, RANGE_DAYS[choice])}</Text> : last === undefined ? <Text style={[s.note, muted]}>{NO_LIFT_SESSIONS_TEXT}</Text> : (
          <>
            <Card theme={theme}>
              <View style={s.spread}>
                <Text style={[s.value, { color: theme.text }]}>{`${fmtKg(last.weightKg)} kg`}</Text>
                <Text style={[s.trend, { color: found.lift ? trendColor(theme, found.lift.status) : theme.muted }]}>{found.lift ? trendText(found.lift) : "Not enough data"}</Text>
              </View>
              <View style={s.spread}>
                <Text style={[s.cell, muted]}>{`Started at ${fmtKg(found.sessions[0]!.weightKg)} kg`}</Text>
                <Text style={[s.cell, muted]}>{choice === "month" ? "Month" : "3 months"}</Text>
              </View>
              {lastDown ? <Text style={[s.cell, s.divided, muted, { borderTopColor: theme.line }]}>Last session down</Text> : null}
            </Card>
            <Card theme={theme}>
              <Text style={[s.cardTitle, { color: theme.text }]}>Top set weight</Text>
              <Text style={[s.cell, muted]}>{NO_USUAL_TEXT}</Text>
              <LiftChart theme={theme} color={trendColor(theme, found.lift?.status ?? { kind: "none" })} sessions={found.sessions} range={found.range} selected={selected} select={setSelected} />
              {found.sessions.some((x) => x.pr) ? <Text style={[s.cell, muted]}>A ringed dot is a PR.</Text> : null}
            </Card>
            <View style={[s.spread, s.sectionRow]}>
              <Text style={[s.section, { color: theme.text }]} accessibilityRole="header">Sessions</Text>
              <Text style={[s.cell, muted]}>{`${found.sessions.length} ${found.sessions.length === 1 ? "session" : "sessions"}`}</Text>
            </View>
            <Card theme={theme}>
              <View>
                <View style={s.heading} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                  <Text style={[s.strong, s.date, muted]}>Date</Text>
                  <Text style={[s.strong, s.top, s.centred, muted]}>Top set</Text>
                  <Text style={[s.strong, s.volume, muted]}>Volume</Text>
                </View>
                {[...found.sessions].reverse().map((x) => <SessionRow key={x.id} theme={theme} session={x} selected={x.id === selected} select={() => { setSelected(x.id); }} />)}
              </View>
            </Card>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  screen: { ...PAGE_COLUMN, gap: 12, paddingTop: 8 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: 16 },
  tap: { minHeight: 44, justifyContent: "center" },
  close: { minWidth: 44, alignItems: "flex-end" },
  cross: { fontSize: 28 },
  back: { fontSize: 17, fontWeight: "700" },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, marginHorizontal: 16 },
  note: { fontSize: 15, marginHorizontal: 16 },
  spread: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  value: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
  trend: { fontSize: 17, fontWeight: "700" },
  divided: { borderTopWidth: 1, paddingTop: 8 },
  cardTitle: { fontSize: 17, fontWeight: "700" },
  sectionRow: { marginHorizontal: 16 },
  section: { fontSize: 22, fontWeight: "700" },
  heading: { flexDirection: "row", gap: 8, paddingBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 56, borderTopWidth: 1, paddingVertical: 8 },
  date: { flex: 1 },
  top: { flex: 1.2 },
  centred: { textAlign: "center", fontVariant: ["tabular-nums"] },
  volume: { flex: 1, alignItems: "flex-end", textAlign: "right" },
  strong: { fontSize: 15, fontWeight: "700" },
  cell: { fontSize: 15, fontVariant: ["tabular-nums"] },
});
