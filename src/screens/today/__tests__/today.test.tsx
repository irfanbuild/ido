// The Today screen over a real session and an in-memory cache, one test per state.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { useState } from "react";
import { Dimensions, StyleSheet } from "react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { Network } from "../../../garmin/auth/index.ts";
import { addDays } from "../../../garmin/data/dates.ts";
import type { Activity, DailySummary, StrengthSet } from "../../../garmin/data/types.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { blank, flatDays, FLAT, NOW, TODAY } from "../../../today/__tests__/helpers.ts";
import { HIDDEN_TEXT, TodayScreen } from "../TodayScreen.tsx";
import { PALETTES } from "../../tokens.ts";
import { DAY_PART_CHECK_MS } from "../useDayPart.ts";

const YESTERDAY = addDays(TODAY, -1);
function Defaults({ children }: { children: React.ReactNode }) {
  const [prefs] = useState(() => createMemoryPrefs());
  return <PrefsProvider prefs={prefs}>{children}</PrefsProvider>;
}
interface Opts { summaries?: DailySummary[]; activities?: Activity[]; sets?: StrengthSet[]; offline?: boolean; lastSyncAt?: string }
async function show(o: Opts) {
  const cache = new MemoryCache();
  for (const s of o.summaries ?? []) await cache.upsertDailySummary(s);
  await cache.upsertActivities(o.activities ?? []);
  for (const a of o.activities ?? []) await cache.replaceStrengthSets(a.id, (o.sets ?? []).filter((x) => x.activityId === a.id));
  if (o.lastSyncAt) await cache.setSyncState("last_sync_at", o.lastSyncAt);
  const session = createSession({
    auth: {
      login: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null"),
      restore: async () => { if (o.offline) throw new Network(); return { displayName: "T" }; },
    },
    peekTokens: async () => ({ displayName: "T" }), now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<Defaults><SessionProvider session={session}><TodayScreen now={() => NOW} /></SessionProvider></Defaults>);
  return session;
}
const tileKeys = (): string[] => screen.queryAllByTestId(/^tile-(?!row)/).map((n) => String(n.props.testID).slice(5));
// A flat fortnight plus today, with changes. Body Battery and stress are read from yesterday.
const week = (today: Partial<DailySummary> = {}, yesterday: Partial<DailySummary> = {}): DailySummary[] =>
  [...flatDays(TODAY).map((d) => (d.date === YESTERDAY ? { ...d, ...yesterday } : d)), { ...blank(TODAY), ...FLAT, hrvStatus: "BALANCED", sleepScore: 81, ...today }];

it("shows Loading while it reads the cache", async () => {
  const cache = new MemoryCache();
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  jest.spyOn(session, "readRange").mockReturnValue(new Promise(() => undefined)); // the cache never answers
  await render(<Defaults><SessionProvider session={session}><TodayScreen now={() => NOW} /></SessionProvider></Defaults>);
  expect(await screen.findByText("Loading…")).toBeTruthy();
  expect(screen.queryByText("Not enough history yet")).toBeNull();
});

it("with no history: a calm line, empty rings, no focus or tiles, and one line about the hidden ones", async () => {
  await show({});
  expect(await screen.findByText("Not enough history yet")).toBeTruthy();
  expect(screen.getByLabelText("Sleep. No data. Sleep score")).toBeTruthy();
  expect(screen.queryByTestId("tile-row")).toBeNull();
  expect(screen.getByText(HIDDEN_TEXT)).toBeTruthy();
  expect(screen.queryByText("Today's Focus")).toBeNull();
  expect(screen.queryByText(/Your body is ready|Mostly steady|Take it gently/)).toBeNull();
});

it("all clear: the headline, the focus, then the default tiles that have something to show, two to a row", async () => {
  await show({ summaries: week() });
  expect(await screen.findByText("Your body is ready.")).toBeTruthy();
  expect(screen.getByText("5 of 5 signals are in your usual or better.")).toBeTruthy();
  expect(screen.getByText("Today's Focus")).toBeTruthy();
  // No activity, no strength session and no readiness: those three are hidden, which is normal and needs no line.
  expect(tileKeys()).toEqual(["hrv", "rhr", "steps"]);
  expect(screen.getAllByTestId("tile-row")).toHaveLength(2);
  expect(screen.queryByText(HIDDEN_TEXT)).toBeNull();
  expect(screen.queryByText("No data")).toBeNull();
  expect(screen.getByText("Right on your 14-day average (8,000)")).toBeTruthy();
  expect(screen.queryByText(/Connecting the dots|Tomorrow/)).toBeNull();
});

it("mostly steady with one signal off", async () => {
  await show({ summaries: week({ restingHeartRate: 62 }) });
  expect(await screen.findByText("1 of 5 signals is off your usual.")).toBeTruthy();
});

it("mostly steady with two signals off, with the delta in words on the ring and the tile", async () => {
  await show({ summaries: week({ hrvLastNightAvg: 47 }, { bodyBatteryHigh: 60 }) });
  expect(await screen.findByText("2 of 5 signals are off your usual.")).toBeTruthy();
  expect(screen.getByText("1 ms below your typical range (48–52)")).toHaveStyle({ color: PALETTES.light.watch }); // HRV 47 against an edge of 48: a little off
  expect(screen.getByText("15 well below typical")).toHaveStyle({ color: PALETTES.light.bad }); // Body Battery 60 against an edge of 75
  expect(screen.getAllByText("Within typical")[0]).toHaveStyle({ color: PALETTES.light.good });
});

it("recovery low with three signals off", async () => {
  await show({ summaries: week({ hrvLastNightAvg: 40, restingHeartRate: 70, sleepSeconds: 4 * 3600 }) });
  expect(await screen.findByText("Take it gently today.")).toBeTruthy();
  expect(screen.getByText("3 of 5 signals are off your usual.")).toBeTruthy();
});

it("a signal with no value is left out of the verdict and has no tile", async () => {
  await show({ summaries: week({ restingHeartRate: null }) });
  expect(await screen.findByText("Your body is ready.")).toBeTruthy();
  expect(screen.getByText("4 of 4 signals are in your usual or better.")).toBeTruthy();
  expect(tileKeys()).toEqual(["hrv", "steps"]);
  expect(screen.getByRole("link", { name: HIDDEN_TEXT })).toBeTruthy(); // a scored signal tile that is on has no data
});

it("the line about waiting tiles can be dismissed", async () => {
  await show({ summaries: week({ restingHeartRate: null }) });
  await fireEvent.press(await screen.findByRole("button", { name: "Dismiss this note" }));
  expect(screen.queryByText(HIDDEN_TEXT)).toBeNull();
});

it("the ring of a part-day number says it is yesterday's", async () => {
  await show({ summaries: week() });
  expect(await screen.findByLabelText("Body Battery. 80. Within typical. Daily peak, yesterday")).toBeTruthy();
});

it("labels yesterday's data when today has no sleep or HRV yet", async () => {
  await show({ summaries: [...flatDays(TODAY), { ...blank(TODAY), steps: 300 }] });
  expect(await screen.findByText("Yesterday's data")).toBeTruthy();
  expect(screen.queryByTestId("tile-activity")).toBeNull();
});

it("older than yesterday: says how old the numbers are, with no verdict words and no focus", async () => {
  await show({ summaries: week().map((d) => ({ ...d, date: addDays(d.date, -2) })) });
  expect(await screen.findByText("Your last numbers are from Mon 30 Nov.")).toBeTruthy();
  expect(screen.getByText("Sync when you can to see today.")).toBeTruthy();
  expect(screen.queryByText(/Your body is ready|signals are in your usual/)).toBeNull();
  expect(screen.queryByText("Today's Focus")).toBeNull();
});

it("My Day gives the day's time and newest activity type, and opens the day", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  const activities: Activity[] = [
    { id: 1, name: null, startUtc: `${TODAY}T07:00:00Z`, startLocal: `${TODAY}T09:00:00`, type: "running", durationSeconds: 1800, calories: 320, avgHeartRate: 150 },
    { id: 2, name: "Legs, with Sam", startUtc: `${TODAY}T10:00:00Z`, startLocal: `${TODAY}T12:00:00`, type: "strength_training", durationSeconds: 3120, calories: 400, avgHeartRate: 120 },
    { id: 3, name: null, startUtc: `${YESTERDAY}T10:00:00Z`, startLocal: `${YESTERDAY}T12:00:00`, type: "cycling", durationSeconds: 600, calories: 50, avgHeartRate: null },
  ];
  await show({ summaries: week(), activities });
  await fireEvent.press(await screen.findByLabelText("My Day. 1h 22m. Strength training and 1 more"));
  expect(push).toHaveBeenCalledWith("/day");
  expect(screen.queryByText(/Cycling/)).toBeNull();
  push.mockRestore();
});

it("gives each tile one label: name, value, status words and the week, and opens its detail", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show({ summaries: week({ hrvLastNightAvg: 44 }) });
  const hrv = await screen.findByRole("button", { name: "HRV status. 44 ms. 4 ms well below your typical range (48–52). Falling this week" });
  expect(hrv.props.accessibilityHint).toBe("Shows detail");
  expect(screen.getByRole("button", { name: "Resting heart rate. 55 bpm. Within your typical range (53–57). Steady this week" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Steps. 8,000 steps. Right on your 14-day average (8,000). Steady this week" })).toBeTruthy();
  await fireEvent.press(hrv);
  expect(push).toHaveBeenCalledWith("/signal/hrv");
  push.mockRestore();
});

it("draws the usual band behind the week, and none for steps", async () => {
  await show({ summaries: week() });
  const inTile = async (key: string, id: string) => within(await screen.findByTestId(`tile-${key}`)).queryAllByTestId(id, { includeHiddenElements: true });
  expect(await inTile("hrv", "spark-band")).toHaveLength(1);
  expect(await inTile("hrv", "spark-point")).toHaveLength(6);
  expect(await inTile("hrv", "spark-today")).toHaveLength(1);
  expect(await inTile("steps", "spark-band")).toHaveLength(0);
});

it("says what it cannot fit on one line with a full stop after the focus title", async () => {
  await show({ summaries: week() });
  expect(await screen.findByLabelText(/^Today's Focus\. Good day to push\./)).toBeTruthy();
});

it.each([[390, 1, "row"], [390, 1.3, undefined], [480, 1.3, "row"], [340, 1, undefined]])("%i wide at font scale %s lays the focus out as a %s", async (width, fontScale, direction) => {
  const before = Dimensions.get("window");
  Dimensions.set({ window: { width, height: 800, scale: 2, fontScale } });
  await show({ summaries: week() });
  const focus = await screen.findByTestId("focus");
  expect(StyleSheet.flatten(focus.props.style).flexDirection).toBe(direction);
  await act(async () => { Dimensions.set({ window: before }); });
});

it("offline with a stale cache: the cached numbers, labelled with their age", async () => {
  await show({ summaries: week(), offline: true, lastSyncAt: new Date(NOW - 3 * 86_400_000).toISOString() });
  expect(await screen.findByText("Your body is ready.")).toBeTruthy();
  expect(screen.getByText("Offline: showing the numbers saved on this phone.")).toBeTruthy();
  expect(screen.getByText("Last synced 3 days ago")).toBeTruthy();
});

it("the sync button runs the sync", async () => {
  const session = await show({ summaries: week() });
  await screen.findByTestId("tile-hrv");
  const sync = jest.spyOn(session, "syncNow").mockResolvedValue(undefined);
  await fireEvent.press(screen.getByLabelText("Sync"));
  expect(sync).toHaveBeenCalledTimes(1);
});

it("pull to refresh runs the sync, and Disconnect has moved to More", async () => {
  const session = await show({ summaries: week() });
  await screen.findByTestId("tile-hrv");
  const sync = jest.spyOn(session, "syncNow").mockResolvedValue(undefined);
  await act(async () => { screen.getByTestId("today-scroll").props.refreshControl.props.onRefresh(); });
  expect(sync).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Disconnect")).toBeNull();
});

// Streak card. TODAY is a Wednesday; `back` days ago is inside this week up to 2, last week from 3 to 9.
const strength = (...back: number[]): { activities: Activity[]; sets: StrengthSet[] } => {
  const activities = back.map((n, i): Activity => ({ id: 100 + i, name: null, startUtc: `${addDays(TODAY, -n)}T17:00:00Z`, startLocal: `${addDays(TODAY, -n)}T19:00:00`, type: "strength_training", durationSeconds: 1800, calories: 200, avgHeartRate: null }));
  return { activities, sets: activities.map((a) => ({ activityId: a.id, order: 0, exerciseKey: "SQUAT/BARBELL_BACK_SQUAT", reps: 8, weightKg: 60, setType: "ACTIVE" })) };
};
const LAST_WEEK = [9, 7, 5];
const dots = () => screen.queryAllByTestId("dot-done").length;

it("no strength sessions: no streak tile", async () => {
  await show({ summaries: week() });
  await screen.findByTestId("tile-hrv");
  expect(screen.queryByText("Streak")).toBeNull();
});

it("streak 0: no number, just the line to start one", async () => {
  await show({ summaries: week(), ...strength(1) });
  expect(await screen.findByText("Start a streak: 3 sessions in a week.")).toBeTruthy();
  expect(screen.queryByText(/week streak/)).toBeNull();
  expect(screen.getByLabelText("Streak. Start a streak: 3 sessions in a week")).toBeTruthy();
  expect(dots()).toBe(1);
  expect(screen.getAllByTestId("dot-open")).toHaveLength(2);
});

it("streak safe: this week has hit and counts", async () => {
  await show({ summaries: week(), ...strength(...LAST_WEEK, 2, 1, 0) });
  expect(await screen.findByText("Streak safe this week.")).toBeTruthy();
  expect(screen.getByLabelText("Streak. 2 week streak. Streak safe this week")).toBeTruthy();
  expect(dots()).toBe(3);
});

it("reachable: sessions to go and days left, the card opens Badges", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show({ summaries: week(), ...strength(...LAST_WEEK, 1) });
  expect(await screen.findByText("1 of 3 this week. 5 days left, 2 to go.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Streak. 1 week streak. 1 of 3 this week. 5 days left, 2 to go"));
  expect(push).toHaveBeenCalledWith("/badges");
  push.mockRestore();
});

it("not reachable: says the streak resets Monday", async () => {
  const sunday = addDays(TODAY, 4);
  const days = week().map((d) => ({ ...d, date: addDays(d.date, 4) }));
  const s = strength(...LAST_WEEK);
  const cache = new MemoryCache();
  for (const d of days) await cache.upsertDailySummary(d);
  await cache.upsertActivities(s.activities);
  for (const a of s.activities) await cache.replaceStrengthSets(a.id, s.sets.filter((x) => x.activityId === a.id));
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<Defaults><SessionProvider session={session}><TodayScreen now={() => Date.parse(`${sunday}T12:00:00`)} /></SessionProvider></Defaults>);
  expect(await screen.findByText("This week can't reach 3 now. Your streak resets Monday; the next one starts then.")).toBeTruthy();
  expect(dots()).toBe(0);
});

it("shows Today without waiting for the history, and keeps it when that read fails", async () => {
  let fail: (e: Error) => void = () => undefined;
  const cache = new MemoryCache();
  for (const d of week()) await cache.upsertDailySummary(d);
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  const read = jest.spyOn(session, "strengthSessions").mockReturnValue(new Promise((_, reject) => { fail = reject; }));
  await render(<Defaults><SessionProvider session={session}><TodayScreen now={() => NOW} /></SessionProvider></Defaults>);
  expect(await screen.findByText("Your body is ready.")).toBeTruthy();
  expect(read).toHaveBeenCalled();
  await act(async () => { fail(new Error("disk")); });
  expect(screen.getByText("Your body is ready.")).toBeTruthy();
  expect(screen.getByTestId("tile-hrv")).toBeTruthy();
  expect(screen.queryByText("Streak")).toBeNull();
});

// A connected session over an ordinary week, for the header.
async function header(at: () => number, extra: Partial<Parameters<typeof createSession>[0]> = {}) {
  const cache = new MemoryCache();
  for (const d of week()) await cache.upsertDailySummary(d);
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }), ...extra,
  });
  await render(<SessionProvider session={session}><TodayScreen now={at} /></SessionProvider>);
  await screen.findByTestId("tile-hrv");
}
const local = (time: string): number => Date.parse(`${TODAY}T${time}:00`); // the phone's local time
const sky = (part: string) => screen.queryByTestId(`sky-${part}`, { includeHiddenElements: true });

it.each([["05:00", "morning", "Good morning"], ["12:00", "afternoon", "Good afternoon"], ["17:00", "evening", "Good evening"], ["20:00", "night", "Good evening"]])("at %s the sky is the %s one and the greeting agrees", async (time, part, hello) => {
  await header(() => local(time!));
  expect(sky(part!)).toBeTruthy();
  expect(screen.getByText(hello!)).toBeTruthy();
  expect(screen.getByText("Your body is ready.")).toBeTruthy();
});

it("moves the sky and greeting on while the screen stays open", async () => {
  jest.useFakeTimers();
  let time = "11:59";
  await header(() => local(time));
  expect(sky("morning")).toBeTruthy();
  time = "12:00";
  await act(async () => { jest.advanceTimersByTime(DAY_PART_CHECK_MS); });
  expect(sky("afternoon")).toBeTruthy();
  expect(screen.getByText("Good afternoon")).toBeTruthy();
  jest.useRealTimers();
});

it("a real session never shows the demo day chips, even with demo days to hand", async () => {
  const names = ["Recovery low", "Mostly steady", "All clear"];
  await header(() => NOW, { demoDays: { names, apply: async () => undefined } });
  for (const name of names) expect(screen.queryByText(name)).toBeNull();
  expect(screen.queryByText("Demo")).toBeNull();
});

it("the avatar opens profile and settings on the More tab", async () => {
  const navigate = jest.spyOn(router, "navigate").mockImplementation(() => undefined);
  await header(() => NOW);
  await fireEvent.press(screen.getByRole("button", { name: "Profile and settings" }));
  expect(navigate).toHaveBeenCalledWith("/more");
  navigate.mockRestore();
});
