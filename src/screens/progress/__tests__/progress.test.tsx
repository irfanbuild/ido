// The Progress screen over a real session and an in-memory cache: empty, short and full states.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { MemoryCache, SYNC_KEYS } from "../../../cache/index.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import type { StrengthSession } from "../../../garmin/data/types.ts";
import { ownerFixture, session as makeSession, set, BENCH } from "../../../strength/__fixtures__/sessions.ts";
import { EMPTY_TEXT, NO_LIFTS_TEXT, NOT_ENOUGH_HINT, ProgressScreen, UNREADABLE_TEXT } from "../ProgressScreen.tsx";
import { BadgesScreen } from "../../badges/BadgesScreen.tsx";
import { axisTicks } from "../VolumeChart.tsx";

const NOW = Date.parse("2026-12-02T12:00:00Z");
async function show(sessions: StrengthSession[], clock: () => number = () => NOW) {
  const cache = new MemoryCache();
  for (const s of sessions) { await cache.upsertActivities([s.activity]); await cache.replaceStrengthSets(s.activity.id, s.sets); }
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: clock, syncDays: 1, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  const reads = jest.spyOn(session, "strengthSessions");
  await render(<SessionProvider session={session}><ProgressScreen now={() => NOW} /></SessionProvider>);
  return { session, reads };
}

it("shows the empty state and the fixed goal when there are no strength sessions", async () => {
  await show([]);
  expect(await screen.findByText(EMPTY_TEXT)).toBeTruthy();
  expect(screen.getByText("Build strength")).toBeTruthy();
  expect(screen.queryByText(/headline|doubled/)).toBeNull();
  expect(screen.getByLabelText("Badges, 0 of 5 badges earned, No streak yet")).toBeTruthy();
});

it("shows the list without a headline under 3 full weeks", async () => {
  const s = [1, 2, 3, 4].map((d) => makeSession(`2026-11-2${d}T18:00:00`, [set(BENCH, 40 + d, 5), set(BENCH, 30, 5)]));
  await show(s);
  expect(await screen.findByText("Not enough data")).toBeTruthy();
  expect(screen.getByText("4 sessions")).toBeTruthy();
  expect(screen.getByText("Bench press")).toBeTruthy();
  expect(screen.getByText("41 → 44 kg")).toBeTruthy();
  expect(screen.getByText(NOT_ENOUGH_HINT)).toBeTruthy();
});

it("keeps what is on screen when the re-read after a sync fails", async () => {
  let time = NOW;
  const { session, reads } = await show(ownerFixture(), () => time);
  expect(await screen.findByText("36 sessions")).toBeTruthy();
  await act(() => session.syncNow()); // the first sync (it is its own first pass, with its own reads)
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  reads.mockRejectedValue(new Error("disk"));
  reads.mockClear();
  time += 60_000; // a new last sync time, so the screen reads again
  await act(() => session.syncNow());
  expect(reads).toHaveBeenCalledTimes(1);
  expect(screen.getByText("36 sessions")).toBeTruthy();
  expect(screen.queryByText(UNREADABLE_TEXT)).toBeNull();
});

it("says so when the first read fails", async () => {
  jest.spyOn(MemoryCache.prototype, "getStrengthSessionsBatched").mockRejectedValueOnce(new Error("disk"));
  await show([]);
  expect(await screen.findByText(UNREADABLE_TEXT)).toBeTruthy();
});

it("lists a one session lift as not enough data, and says when there is no lift at all", async () => {
  await show([makeSession("2026-11-30T18:00:00", [set(BENCH, 40, 5)])]);
  expect(await screen.findByRole("button", { name: "Bench press, 40 kilograms, Not enough data" })).toBeTruthy();
  expect(screen.getByText("40 kg")).toBeTruthy();
  expect(screen.queryByText(NO_LIFTS_TEXT)).toBeNull();
  expect(screen.getByText("1 session")).toBeTruthy();
});

it("keeps the ticks of a 1 kg week distinct", () => {
  expect(axisTicks(0.001)).toEqual([0.0005, 0.001]);
});

it("puts 2 or 3 round gridlines at or over the tallest week", () => {
  expect(axisTicks(0)).toEqual([0.5, 1]);
  expect(axisTicks(9.6)).toEqual([5, 10]);
  expect(axisTicks(18.8)).toEqual([10, 20]);
  for (let max = 0.1; max < 200; max += 0.7) {
    const ticks = axisTicks(max);
    expect([2, 3]).toContain(ticks.length);
    expect(ticks[ticks.length - 1]!).toBeGreaterThanOrEqual(max);
  }
});

it("shows headline, chart summary, lifts and nudge, and switches the range", async () => {
  const { reads } = await show(ownerFixture());
  expect(await screen.findByText("Your weekly volume has doubled.")).toBeTruthy();
  expect(screen.getByText("36 sessions")).toBeTruthy();
  expect(screen.getByLabelText(/^Weekly volume in tonnes: .*2026-09-07 8\.5, /)).toBeTruthy();
  expect(screen.getByText("First full week: 8.5 t")).toBeTruthy();
  expect(screen.getByText("Bench press has stayed at 40 kg for 13 sessions.")).toBeTruthy();
  expect(screen.getByLabelText(/PR · \+73%$/)).toBeTruthy();
  expect(screen.getByText("Down 10%")).toBeTruthy();
  expect(screen.getByText("Build strength")).toBeTruthy();
  expect(reads).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByText("Month"));
  expect(await screen.findByLabelText(/^Weekly volume in tonnes: 2026-11-02 /)).toBeTruthy();
  expect(reads).toHaveBeenCalledTimes(1);
});

it("shows what is loaded so far while the history fills in", async () => {
  const cache = new MemoryCache();
  for (const s of [1, 2, 3].map((d) => makeSession(`2026-11-2${d}T18:00:00`, [set(BENCH, 40, 5)]))) {
    await cache.upsertActivities([s.activity]);
    await cache.replaceStrengthSets(s.activity.id, s.sets);
  }
  await cache.setSyncState(SYNC_KEYS.lastSyncedDate, "2026-12-02");
  await cache.setSyncState(SYNC_KEYS.historyFrom, "2026-09-04");
  await cache.setSyncState(SYNC_KEYS.historyTo, "2026-11-20");
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: () => new Promise<Response>(() => undefined) },
    peekTokens: async () => null, now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<SessionProvider session={session}><ProgressScreen now={() => NOW} /><BadgesScreen now={() => NOW} /></SessionProvider>);
  await act(async () => { await session.start(); });
  expect(await screen.findAllByText("3 sessions so far, full view at 90 days")).toHaveLength(2);
});

it("a lift card is a button that opens the lift, and the range stays", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show(ownerFixture());
  const card = await screen.findByRole("button", { name: /^Barbell row, 50 to 45 kilograms, Down 10%$/ });
  expect(card.props.accessibilityHint).toBe("Shows the lift");
  await fireEvent.press(card);
  expect(push).toHaveBeenLastCalledWith({ pathname: "/lift/[name]", params: { name: "ROW~BARBELL_ROW" } });
  push.mockRestore();
});

it("shows no lift text when nothing has a weight", async () => {
  await show([makeSession("2026-11-30T18:00:00", [set(BENCH, null, 5)])]);
  expect(await screen.findByText(NO_LIFTS_TEXT)).toBeTruthy();
});
