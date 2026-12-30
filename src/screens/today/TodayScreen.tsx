// Home: a hero with one headline, three rings, Today's Focus, then the user's tiles. Reads only the cache
// (rules in src/today/, written up in docs/today.md). The sync button and pull to refresh run the sync. On a
// wide window a tap opens the detail beside the grid instead of over it.
import { router } from "expo-router";
import { Wordmark } from "../../brand/Wordmark.tsx";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { WORDS } from "../../platform/words";
import { addDays, localDateOf } from "../../garmin/data/dates.ts";
import type { Activity, DailySummary, StrengthSession } from "../../garmin/data/types.ts";
import { showDemoLabel } from "../../demo/clean.ts";
import { usePref } from "../../prefs/provider.tsx";
import { TILES_NOTE_PREF } from "../../prefs/tilesNote.ts";
import { unavailableTiles } from "../keyLimits.ts";
import { useTodayCards } from "../../prefs/useTodayCards.ts";
import { useSession, useSessionState } from "../../session/provider.tsx";
import { activityRows, evaluateToday, firstName, loadingTile, BASELINE_READY_DAYS, HISTORY_DAYS, focusFor, GREETINGS, heroText, isScoredTile, learningText, mostOff, rereadStep, ringsFor, staleHero, tileFor, type Target, type Tile, type TileData } from "../../today/index.ts";
import { BadgesScreen } from "../badges/BadgesScreen.tsx";
import { DayScreen } from "../day/DayScreen.tsx";
import { Icon } from "../icons.tsx";
import { InstallNudge } from "../install/InstallNudge.tsx";
import { isWide, paneWidth, tileColumns } from "../layout.ts";
import { describeError } from "../login/messages.ts";
import { SignalScreen } from "../signal/SignalScreen.tsx";
import { useStatusStrip } from "../StatusStrip.tsx";
import { useTabBarSpace } from "../tabSpace.ts";
import { useTheme } from "../theme.ts";
import { Card, OPEN_HINT } from "./cards.tsx";
import { FetchingPanel } from "./FetchingPanel.tsx";
import { Rings } from "./Rings.tsx";
import { Sky } from "./Sky.tsx";
import { TileGrid } from "./TileGrid.tsx";
import { useDayPart } from "./useDayPart.ts";
import { paneOpener, usePane } from "./usePane.ts";

export function formatAge(fromIso: string | null, nowMs: number): string {
  if (fromIso === null) return "never";
  const minutes = Math.floor((nowMs - Date.parse(fromIso)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / 1440)} days ago`;
}

const READ_DAYS = HISTORY_DAYS; // the same 90 days the detail screens go back
export const NO_TILES_TEXT = "No tiles are switched on. Choose them in More, under Home tiles.";
export const HIDDEN_TEXT = "Some tiles appear when Garmin has the data. Settings lists them all.";
const NARROW = 360; // under this width, at the system's font size, "See what changed" sits under the focus list, not beside it
const EMPTY_LINE = "Wear your watch overnight, then pull down to sync.";
const FETCHING_LINE = "Your numbers fill in as each day arrives.";
const STOPPED_LINE = "Your numbers appear here once the fetch finishes.";

interface Loaded { summaries: DailySummary[]; activities: Activity[]; sessions: StrengthSession[] }

const openTiles = (): void => { router.push("/today-cards"); };
const push = (target: Target): void => { router.push(target === "badges" ? "/badges" : target === "activity" ? "/day" : `/signal/${target}`); };
const openProfile = (): void => { router.navigate("/more"); };

export function TodayScreen({ now = Date.now }: { now?: () => number }) {
  const session = useSession();
  const state = useSessionState();
  const theme = useTheme();
  const [cards] = useTodayCards();
  const { top, scrollProps, strip } = useStatusStrip();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [history, setHistory] = useState<StrengthSession[] | null>(null); // all cached strength sessions, for the streak
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  const [picked, setPicked] = useState<string | undefined>(() => session.demoDayNames[0]); // the demo cache starts on the first day
  const bottomSpace = useTabBarSpace();
  const part = useDayPart(now);
  const { width, fontScale } = useWindowDimensions();
  const wide = isWide(width);
  const { pane, open: select, close } = usePane(wide);
  const [noteDismissed, setNoteDismissed] = usePref(TILES_NOTE_PREF);
  const column = width - (pane === null ? 0 : paneWidth(width));
  const narrow = column / fontScale < NARROW; // a large system font makes it as cramped as a small phone
  const connected = state.kind === "connected";
  const syncedAt = state.kind === "connected" ? state.info.lastSyncAt : null;
  const today = localDateOf(now());
  const filling = state.kind === "connected" ? state.history : undefined;
  const firstSync = state.kind === "connected" ? state.firstSync : undefined;
  // The first pass is under way: what is not in yet is loading, not missing.
  const fetching = firstSync !== undefined && firstSync.failed !== true;
  // While the history fills in, days are read every few that arrive, and not at all once past what Today shows.
  // The first pass reads on each day, so the rings and tiles fill in as it lands.
  const seen = firstSync ? `first ${firstSync.done}` : filling && filling.done > READ_DAYS ? "older" : `${syncedAt} ${rereadStep(filling)}`;
  useEffect(() => {
    if (!connected) return;
    let live = true;
    session.readRange({ from: addDays(today, -READ_DAYS), to: today }).then((d) => { if (live) { setData(d); setFailed(false); } }, () => { if (live) setFailed(true); });
    // Read on its own, so Today never waits for it; if it fails only the streak card is missing.
    session.strengthSessions({ from: "0000-01-01", to: today }).then((x) => { if (live) setHistory(x); }, () => { if (live) setHistory(null); });
    return () => { live = false; };
  }, [session, connected, today, seen, reload]);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try { await session.syncNow(); } finally { setRefreshing(false); setReload((n) => n + 1); }
  }, [session]);
  const pickDay = async (name: string): Promise<void> => { await session.selectDemoDay(name); setPicked(name); setReload((n) => n + 1); };

  const open: (target: Target, from?: string) => void = wide ? select : push;

  if (state.kind !== "connected") return null;
  const view = data === null ? null : evaluateToday(data.summaries, now());
  const summaries = data?.summaries ?? [];
  const rows = data === null ? [] : activityRows(view?.shown ?? today, data.activities, data.sessions);
  const stale = view !== null && view.shown < addDays(today, -1);
  // No verdict yet only because the days that make one are still loading.
  const learning = view?.verdict.kind === "insufficient" ? learningText(filling, BASELINE_READY_DAYS) : null;
  const hero = learning !== null ? { headline: "Learning your patterns", line: `Ready at ${Math.min(BASELINE_READY_DAYS, filling!.total)} days.` } : data === null ? { headline: failed ? "The saved numbers could not be read." : "Loading…", line: "" }
    : view === null ? (firstSync ? { headline: "Getting your first days", line: firstSync.failed ? STOPPED_LINE : FETCHING_LINE } : { headline: "Not enough history yet", line: EMPTY_LINE }) : stale ? staleHero(view.shown) : heroText(view.verdict);
  const name = firstName(state.displayName);
  const hello = GREETINGS[part];
  const focus = focusFor(view, summaries);
  const tileData: TileData = { view, summaries, rows, activities: data?.activities ?? [], history, today, ...(filling ? { filling } : {}) };
  const unavailable = unavailableTiles(state);
  const on = cards.filter((c) => c.on && !unavailable.includes(c.key));
  const tiles = on.flatMap((c): Tile[] => { const t = tileFor(c.key, tileData) ?? (fetching ? loadingTile(c.key) : null); return t === null ? [] : [t]; });
  // A ring with no value yet is on its way while the first pass runs.
  const rings = ringsFor(view, summaries).map((r) => (fetching && r.value === null ? { ...r, line: "Loading…", spoken: `${r.name}. Loading` } : r));
  // A rest day or a watch without Training Readiness is normal; a scored signal with no data is worth saying, once.
  const waiting = !noteDismissed && on.some((c) => isScoredTile(c.key) && !tiles.some((t) => t.key === c.key));
  const ink = { color: theme.heroText };
  const meta = { color: theme.muted };
  return (
    <View style={[s.root, wide && s.split, { backgroundColor: theme.page }]}>
      <View style={s.column}>
      <ScrollView testID="today-scroll" contentContainerStyle={[s.screen, { paddingBottom: bottomSpace }]}
        {...scrollProps}
        refreshControl={state.demo ? undefined : <RefreshControl refreshing={refreshing} onRefresh={() => { void refresh(); }} />}>
        <View style={[s.hero, { paddingTop: top + 14 }]}>
          <Sky part={part} theme={theme} />
          <View style={wide ? s.capped : null}>
          <View style={s.top}>
            <View style={s.side}>
              <Pressable accessibilityRole="button" accessibilityLabel="Profile and settings" onPress={openProfile} hitSlop={10}
                style={[s.avatar, { backgroundColor: theme.chip, borderColor: theme.line }]}>
                {name ? <Text style={[s.initial, { color: theme.text }]} maxFontSizeMultiplier={1.3}>{name.charAt(0)}</Text> : <Icon name="person" color={theme.text} size={16} />}
              </Pressable>
            </View>
            <Wordmark header height={28} variant={theme.mode === "dark" ? "onDark" : "onLight"} />
            <View style={[s.side, s.sideEnd]}>
              {showDemoLabel(state.demo) ? (
                <View style={[s.demo, { backgroundColor: theme.chip, borderColor: theme.line }]} accessible accessibilityLabel="Demo mode: made-up data, no Garmin account.">
                  <Text style={[s.demoText, { color: theme.text }]}>Demo</Text>
                </View>
              ) : null}
              <Pressable accessibilityRole="button" accessibilityLabel={refreshing ? "Syncing" : "Sync"} accessibilityState={{ disabled: state.demo === true || refreshing, busy: refreshing }}
                disabled={state.demo === true || refreshing} onPress={() => { void refresh(); }} style={s.sync} hitSlop={10}>
                {refreshing ? <ActivityIndicator size="small" color={theme.heroText} /> : <Icon name="sync" color={theme.heroText} size={20} />}
              </Pressable>
            </View>
          </View>
          {state.demo ? (
            <View style={s.chips}>
              {session.demoDayNames.map((day) => (
                <Pressable key={day} accessibilityRole="button" accessibilityState={{ selected: picked === day }} onPress={() => { void pickDay(day); }} style={[s.chip, { backgroundColor: theme.chip, borderColor: theme.line }]}>
                  <Text style={[s.chipText, { color: theme.text }]}>{day}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={s.greet}>
            <Text style={[s.kicker, ink]}>{name ? `${hello}, ${name}` : hello}</Text>
            <Text style={[s.headline, ink]} accessibilityRole="header">{hero.headline}</Text>
            {hero.line === "" ? null : <Text style={[s.small, ink]}>{hero.line}</Text>}
          </View>
          </View>
        </View>

        <View style={[s.body, wide ? s.capped : null]}>

        <FetchingPanel progress={firstSync} error={state.syncError} onRetry={() => { void refresh(); }} />

        {filling?.running && firstSync === undefined ? (
          <View style={s.building} accessible accessibilityRole="progressbar" accessibilityLabel={`Fetching your last ${filling.total} days, ${filling.done} of ${filling.total}`} accessibilityValue={{ min: 0, max: filling.total, now: filling.done }}>
            <View style={s.fetching}>
              <ActivityIndicator size="small" color={theme.muted} />
              <Text style={[s.metaText, meta]}>{`Fetching your last ${filling.total} days… ${filling.done} of ${filling.total}`}</Text>
            </View>
            <View style={[s.track, { backgroundColor: theme.track }]}>
              <View style={[s.fill, { backgroundColor: theme.charge, width: `${(filling.done / filling.total) * 100}%` }]} />
            </View>
          </View>
        ) : null}

        {state.syncError !== undefined && firstSync === undefined ? <Text style={[s.error, { color: theme.error }]}>{`The last sync did not finish. ${describeError(state.syncError)}`}</Text> : null}

        {data === null ? null : (
          <>
            <Rings rings={rings} theme={theme} open={open} />
            <View style={s.meta}>
              {view?.label ? <Text style={[s.metaText, s.strong, meta]}>{view.label}</Text> : null}
              <Text style={[s.metaText, meta]}>{refreshing || fetching ? "Syncing…" : `Last synced ${formatAge(syncedAt, now())}`}</Text>
              {state.offline ? <Text style={[s.metaText, meta]}>{WORDS.offline}</Text> : null}
            </View>
            <InstallNudge />
            {focus.length === 0 ? null : (
              <Card theme={theme}>
                <View testID="focus" style={narrow ? s.focusStacked : s.focus}>
                  <View style={narrow ? s.ticks : [s.ticks, s.ticksBeside]} accessible accessibilityLabel={["Today's Focus.", ...focus].join(" ")}>
                    <View style={s.focusHead}>
                      <View style={[s.badge, { borderColor: theme.charge }]}><Icon name="target" color={theme.charge} size={16} width={2.4} /></View>
                      <Text style={[s.focusTitle, { color: theme.text }]}>Today's Focus</Text>
                    </View>
                    {focus.map((line) => (
                      <View key={line} style={s.tick}>
                        <View style={s.tickIcon}><Icon name="tick" color={theme.charge} size={14} width={3} /></View>
                        <Text style={[s.tickText, { color: theme.body }]}>{line}</Text>
                      </View>
                    ))}
                  </View>
                  <View style={[narrow ? s.ruleAcross : s.ruleDown, { backgroundColor: theme.track }]} />
                  <Pressable accessibilityRole="button" accessibilityLabel="See what changed" nativeID={paneOpener("why")} accessibilityHint={OPEN_HINT} onPress={() => { open(mostOff(view), "why"); }} style={narrow ? s.whyUnder : s.why}>
                    <Text style={[s.whyText, { color: theme.sleep }]}>See what changed</Text>
                    <Text style={[s.whyArrow, { color: theme.sleep }]}>→</Text>
                  </Pressable>
                </View>
              </Card>
            )}
            {tiles.length === 0 ? null : <TileGrid tiles={tiles} columns={tileColumns(width, pane !== null)} theme={theme} selected={pane} open={open} />}
            {on.length === 0 || waiting ? (
              <View style={s.quiet}>
                <Pressable accessibilityRole="link" onPress={openTiles} style={s.quietTap}>
                  <Text style={[s.metaText, meta]}>{on.length === 0 ? NO_TILES_TEXT : HIDDEN_TEXT}</Text>
                </Pressable>
                {on.length === 0 ? null : (
                  <Pressable accessibilityRole="button" accessibilityLabel="Dismiss this note" onPress={() => { setNoteDismissed(true); }} style={s.quietTap}>
                    <Text style={[s.metaText, s.strong, { color: theme.text }]}>Dismiss</Text>
                  </Pressable>
                )}
              </View>
            ) : null}
          </>
        )}
        </View>

      </ScrollView>
      {strip}
      </View>
      {pane === null ? null : (
        <View testID="detail-pane" style={[s.pane, { width: paneWidth(width), borderColor: theme.line }]}>
          {/* A new key reads the cache again: another demo day, or a finished sync. */}
          {pane === "badges" ? <BadgesScreen key={reload} now={now} onClose={close} />
            : pane === "activity" ? <DayScreen key={reload} now={now} onClose={close} />
            : <SignalScreen key={`${pane}-${reload}`} signal={pane} now={now} onClose={close} />}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  screen: { gap: 12 },
  split: { flexDirection: "row" },
  column: { flex: 1, minWidth: 0 },
  capped: { width: "100%", maxWidth: 1100, alignSelf: "center" },
  body: { gap: 12 },
  pane: { borderLeftWidth: 1 },
  quiet: { alignItems: "center", paddingHorizontal: 16 },
  quietTap: { minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center" },
  building: { marginHorizontal: 16, gap: 4, marginBottom: 12 },
  track: { height: 3, borderRadius: 2, overflow: "hidden" },
  fill: { height: 3 },
  side: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  sideEnd: { justifyContent: "flex-end" },
  demo: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  demoText: { fontSize: 15, fontWeight: "700" },
  meta: { alignItems: "center", paddingHorizontal: 16, marginTop: -4 },
  metaText: { fontSize: 15, textAlign: "center" },
  fetching: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  hero: { minHeight: 250, paddingHorizontal: 16, paddingBottom: 30 },
  top: { flexDirection: "row", alignItems: "center" },
  avatar: { minWidth: 30, minHeight: 30, borderRadius: 999, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  initial: { fontSize: 15, fontWeight: "700" },
  sync: { minWidth: 30, minHeight: 30, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 15, fontWeight: "600" },
  greet: { marginTop: 26, gap: 4 },
  kicker: { fontSize: 15, fontWeight: "700", letterSpacing: 1.8, textTransform: "uppercase" },
  headline: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, maxWidth: 300 },
  small: { fontSize: 15, lineHeight: 21, maxWidth: 320 },
  strong: { fontWeight: "700" },
  error: { fontSize: 15, marginHorizontal: 16 },
  focus: { flexDirection: "row", gap: 10 },
  focusStacked: { gap: 10 },
  focusHead: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 2 },
  badge: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  ticks: { gap: 6 },
  ticksBeside: { flex: 1 },
  focusTitle: { flex: 1, fontSize: 19, fontWeight: "700" },
  tick: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  tickText: { flex: 1, fontSize: 17, lineHeight: 24 },
  tickIcon: { height: 24, justifyContent: "center" },
  ruleDown: { width: 1 },
  ruleAcross: { height: 1 },
  why: { width: 80, minHeight: 44, justifyContent: "center", gap: 4 },
  whyUnder: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  whyText: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  whyArrow: { fontSize: 20, fontWeight: "700" },
});
