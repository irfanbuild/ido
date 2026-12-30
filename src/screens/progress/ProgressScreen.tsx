// Progress, strength goal: the headline, weekly volume, one observation, the streak and each lift.
// Reads cached sessions through the session; the arithmetic is in src/strength/ and src/streaks/
// (rules in docs/progress.md), this only draws. On a wide window a lift opens beside the list.
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { localDateOf } from "../../garmin/data/dates.ts";
import type { StrengthSession } from "../../garmin/data/types.ts";
import { useSession, useSessionState } from "../../session/provider.tsx";
import { badges, streakAt } from "../../streaks/index.ts";
import { comparable, liftSlug, MIN_FULL_WEEKS, RANGE_DAYS, rangeEnding, summarize, tonnes } from "../../strength/index.ts";
import { ALL_HISTORY, learningText, rereadStep, soFarText } from "../../today/index.ts";
import { AppHeader } from "../AppHeader.tsx";
import { Icon } from "../icons.tsx";
import { SETS_NEED_SIGN_IN, usesKey } from "../keyLimits.ts";
import { isWide, paneWidth, RAIL_WIDTH } from "../layout.ts";
import { LiftScreen } from "../lift/LiftScreen.tsx";
import { useStatusStrip } from "../StatusStrip.tsx";
import { useTabBarSpace } from "../tabSpace.ts";
import { useTheme } from "../theme.ts";
import { Card } from "../today/cards.tsx";
import { statusColor } from "../today/palette.ts";
import { usePane } from "../today/usePane.ts";
import type { Theme } from "../tokens.ts";
import { LiftCard } from "./LiftCard.tsx";
import { RangeToggle } from "./RangeToggle.tsx";
import { useRange } from "./useRange.ts";
import { VolumeChart } from "./VolumeChart.tsx";

export const EMPTY_TEXT = "Log a strength workout on your watch, sync, and your progress shows here";
export const NOT_ENOUGH_HINT = `The headline compares your first and latest full week in this range. It needs ${MIN_FULL_WEEKS} full weeks with workouts, and a weight lifted in the first.`;
export const NO_LIFTS_TEXT = "A lift shows here once you log a weight for it in this range.";
export const UNREADABLE_TEXT = "The saved numbers could not be read.";
export const KEY_SETS_TEXT = "Your sessions count here. Sets and weights are not in a Personal API key, so volume and lifts need it.";

const TWO_COLUMNS = 580; // of main width, for two lifts side by side

// The way to Badges. The numbers are src/streaks/ over all cached history; absent until it is read.
function StreakLink({ theme, history, today, learning }: { theme: Theme; history: StrengthSession[] | null; today: string; learning: string | null }) {
  const found = useMemo(() => {
    if (history === null || learning !== null) return null;
    const list = badges(history, today);
    return { streak: streakAt(history, today).streak, earned: list.filter((b) => b.earned).length, total: list.length };
  }, [history, today, learning]);
  const streak = found === null ? null : found.streak === 0 ? "No streak yet" : `${found.streak}-week streak`;
  const count = found === null ? null : `${found.earned} of ${found.total} badges earned`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={["Badges", count, streak, learning].filter((x) => x !== null).join(", ")} accessibilityHint="Opens badges" onPress={() => { router.push("/badges"); }}>
      <Card theme={theme}>
        <View style={s.row}>
          <Icon name="flame" color={statusColor("good", theme)} size={28} />
          <View style={s.grow}>
            {streak === null ? null : <Text style={[s.rowTitle, { color: theme.text }]}>{streak}</Text>}
            <Text style={[s.line, { color: theme.muted }]}>{count ?? "Badges"}</Text>
            {learning === null ? null : <Text style={[s.line, { color: theme.muted }]}>{learning}</Text>}
          </View>
          <View style={s.chevron}><Icon name="chevron" color={theme.muted} size={18} /></View>
        </View>
      </Card>
    </Pressable>
  );
}

export function ProgressScreen({ now = Date.now }: { now?: () => number }) {
  const session = useSession();
  const state = useSessionState();
  const theme = useTheme();
  const bottom = useTabBarSpace();
  const { top, scrollProps, strip } = useStatusStrip();
  const { width } = useWindowDimensions();
  const wide = isWide(width);
  const { pane, open, close } = usePane<string>(wide); // the open lift's key
  const [choice, pick] = useRange();
  const [history, setHistory] = useState<StrengthSession[] | null>(null); // all cached strength sessions
  const [failed, setFailed] = useState(false);
  const today = localDateOf(now());
  const syncedAt = state.kind === "connected" ? state.info.lastSyncAt : null;
  const byKey = usesKey(state); // no strength sets: sessions only
  const filling = state.kind === "connected" ? state.history : undefined;
  const filled = rereadStep(filling);
  useEffect(() => {
    let live = true;
    session.strengthSessions({ from: "0000-01-01", to: today }).then((x) => { if (live) { setHistory(x); setFailed(false); } }, () => { if (live) setFailed(true); }); // what is already on screen stays
    return () => { live = false; };
  }, [session, today, syncedAt, filled]);

  // summarize() keeps only the range's sessions, so switching needs no second read.
  const p = useMemo(() => (history === null ? null : summarize(history, rangeEnding(today, choice))), [history, today, choice]);
  const full = p ? comparable(p.weeks) : [];
  const muted = { color: theme.muted };
  // A range reaching past the loaded days waits, and says what is in so far.
  const waiting = learningText(filling, RANGE_DAYS[choice]) === null ? null : filling!;
  const soFar = waiting && p ? soFarText(p.sessionCount, waiting, RANGE_DAYS[choice]) : null;
  const shown = waiting ? null : p;
  const columns = wide && width - RAIL_WIDTH - (pane === null ? 0 : paneWidth(width)) >= TWO_COLUMNS ? 2 : 1;
  const openLift = (key: string): void => { if (wide) open(key); else router.push({ pathname: "/lift/[name]", params: { name: liftSlug(key) } }); };
  return (
    <View style={[s.root, wide && s.split, { backgroundColor: theme.page }]}>
      <View style={s.column}>
        <ScrollView testID="progress-scroll" contentContainerStyle={[s.screen, wide && s.capped, { paddingTop: top + 14, paddingBottom: bottom }]} {...scrollProps}>
          {wide ? null : <AppHeader />}
          <View style={s.header}>
            <View style={s.spread}>
              <Text style={[s.kicker, muted]} accessibilityRole="header">Progress</Text>
              <Text style={[s.line, muted]}>Build strength</Text>
            </View>
            {byKey || shown === null || shown.sessionCount === 0 || shown.headline.kind === "notEnough" ? null : (
              <Text style={[s.headline, { color: theme.text }]} accessibilityRole="header">{shown.headline.text}</Text>
            )}
            {shown === null || shown.sessionCount === 0 ? null : <Text style={[s.line, muted]}>{`${shown.sessionCount} ${shown.sessionCount === 1 ? "session" : "sessions"}`}</Text>}
          </View>
          <View style={wide ? s.segmentWide : null}><RangeToggle theme={theme} choice={choice} pick={pick} /></View>
          {byKey ? (
            <Card theme={theme}>
              <Text style={[s.rowTitle, { color: theme.text }]}>{SETS_NEED_SIGN_IN}</Text>
              <Text style={[s.line, muted]}>{KEY_SETS_TEXT}</Text>
            </Card>
          ) : null}
          {soFar !== null ? <Card theme={theme} spoken={soFar}><Text style={[s.rowTitle, { color: theme.text }]}>{soFar}</Text></Card> : p === null ? <Text style={[s.note, muted]}>{failed ? UNREADABLE_TEXT : "Loading…"}</Text> : byKey ? null : p.sessionCount === 0 ? (
            <Card theme={theme}>
              <View style={s.empty}>
                <View style={[s.emptyMark, { borderColor: theme.charge }]}><Icon name="target" color={theme.charge} size={28} /></View>
                <Text style={[s.emptyText, { color: theme.text }]}>{EMPTY_TEXT}</Text>
              </View>
            </Card>
          ) : (
            <>
              {p.headline.kind !== "notEnough" ? null : (
                <Card theme={theme}>
                  <Text style={[s.rowTitle, { color: theme.text }]}>{p.headline.text}</Text>
                  <Text style={[s.line, muted]}>{NOT_ENOUGH_HINT}</Text>
                </Card>
              )}
              <Card theme={theme}>
                <Text style={[s.rowTitle, { color: theme.text }]}>Weekly volume</Text>
                {p.headline.kind === "notEnough" ? null : (
                  <View>
                    <View style={s.big}>
                      <Text style={[s.figure, { color: theme.text }]}>{`${tonnes(full[full.length - 1]!.volumeKg)} t`}</Text>
                      <Text style={[s.line, muted]}>last full week</Text>
                    </View>
                    <Text style={[s.line, muted]}>{`First full week: ${tonnes(full[0]!.volumeKg)} t`}</Text>
                  </View>
                )}
                <VolumeChart theme={theme} weeks={p.weeks} />
                {p.weeks.every((w) => w.full) ? null : (
                  <View style={s.legend}>
                    <View style={[s.swatch, { borderColor: theme.chartSeries, backgroundColor: `${theme.chartSeries}59` }]} />
                    <Text style={[s.line, muted]}>Part week · not in comparison</Text>
                  </View>
                )}
              </Card>
              {p.insight === null ? null : (
                <Card theme={theme} spoken={`Insight. ${p.insight}`}>
                  <View style={s.row}>
                    <Icon name="target" color={statusColor("good", theme)} size={28} />
                    <View style={s.grow}>
                      <Text style={[s.rowTitle, { color: theme.text }]}>Insight</Text>
                      <Text style={[s.line, muted]}>{p.insight}</Text>
                    </View>
                  </View>
                </Card>
              )}
            </>
          )}
          <StreakLink theme={theme} history={history} today={today} learning={learningText(filling, ALL_HISTORY) === null ? null : `Streak and badges at ${Math.min(ALL_HISTORY, filling!.total)} days`} />
          {byKey || shown === null || shown.sessionCount === 0 ? null : (
            <>
              <View style={[s.spread, s.sectionRow]}>
                <Text style={[s.section, { color: theme.text }]} accessibilityRole="header">Your lifts</Text>
                <Text style={[s.line, muted]}>Top set weight</Text>
              </View>
              {shown.lifts.length === 0 ? <Text style={[s.note, muted]}>{NO_LIFTS_TEXT}</Text> : null}
              <View style={s.lifts}>
                {shown.lifts.map((l) => (
                  <View key={l.key} style={{ width: columns === 2 ? "48.8%" : "100%" }}>
                    <LiftCard theme={theme} lift={l} selected={pane === l.key} onPress={() => { openLift(l.key); }} />
                  </View>
                ))}
              </View>
              {shown.unlabelled === null ? null : <Text style={[s.note, muted]}>{`Unlabelled: ${shown.unlabelled.sets} sets, ${tonnes(shown.unlabelled.volumeKg)} t`}</Text>}
            </>
          )}
        </ScrollView>
        {strip}
      </View>
      {pane === null ? null : (
        <View testID="detail-pane" style={[s.pane, { width: paneWidth(width), borderColor: theme.line }]}>
          <LiftScreen key={pane} exerciseKey={pane} now={now} onClose={close} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  split: { flexDirection: "row" },
  column: { flex: 1, minWidth: 0 },
  capped: { width: "100%", maxWidth: 1100, alignSelf: "center" },
  pane: { borderLeftWidth: 1 },
  screen: { gap: 12 },
  header: { marginHorizontal: 16, gap: 4 },
  spread: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
  kicker: { fontSize: 16, fontWeight: "700" },
  headline: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, maxWidth: 340, marginTop: 6 },
  segmentWide: { alignSelf: "flex-end", width: 320 },
  note: { fontSize: 15, marginHorizontal: 16 },
  line: { fontSize: 15, lineHeight: 21 },
  rowTitle: { fontSize: 17, fontWeight: "700" },
  big: { flexDirection: "row", alignItems: "baseline", gap: 12 },
  figure: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
  legend: { flexDirection: "row", alignItems: "center", gap: 8 },
  swatch: { width: 14, height: 14, borderWidth: 1, borderRadius: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  grow: { flex: 1, gap: 2 },
  chevron: { transform: [{ rotate: "-90deg" }] },
  empty: { alignItems: "center", gap: 14, paddingVertical: 24, paddingHorizontal: 12 },
  emptyMark: { width: 60, height: 60, borderRadius: 30, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 15, lineHeight: 22, textAlign: "center" },
  sectionRow: { marginHorizontal: 16, marginTop: 4 },
  section: { fontSize: 22, fontWeight: "700" },
  lifts: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10, marginHorizontal: 12 },
});
