// Today while the older days of the first sync are still loading: the status line, the learning states, and
// both going away as the days arrive.
import { act, render, screen } from "@testing-library/react-native";
import { MemoryCache, SYNC_KEYS } from "../../../cache/index.ts";
import { addDays } from "../../../garmin/data/dates.ts";
import { RECENT_DAYS } from "../../../garmin/data/index.ts";
import type { StrengthSession } from "../../../garmin/data/types.ts";
import { BENCH, session, set } from "../../../strength/__fixtures__/sessions.ts";
import { Network } from "../../../garmin/auth/index.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { DEFAULT_CARDS, TODAY_CARDS_PREF, toggleCard } from "../../../prefs/todayCards.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { blank, FLAT, flatDays, NOW, TODAY } from "../../../today/__tests__/helpers.ts";
import { learningText, PATTERN_READY_DAYS, signalReadyDays } from "../../../today/index.ts";
import { TodayScreen } from "../TodayScreen.tsx";

// A cache with the newest `done` days of 90 in, and a Garmin that never answers: the backfill stays running.
// Under RECENT_DAYS the first pass is still owed, so there the network fails it and Today opens with what is in.
async function show(done: number, sessions: StrengthSession[] = []) {
  const cache = new MemoryCache();
  for (const s of sessions) { await cache.upsertActivities([s.activity]); await cache.replaceStrengthSets(s.activity.id, s.sets); }
  for (const s of flatDays(TODAY).concat({ ...blank(TODAY), ...FLAT }).filter((x) => x.date > addDays(TODAY, -done))) await cache.upsertDailySummary(s);
  await cache.setSyncState(SYNC_KEYS.lastSyncedDate, TODAY);
  await cache.setSyncState(SYNC_KEYS.historyFrom, addDays(TODAY, -89));
  await cache.setSyncState(SYNC_KEYS.historyTo, addDays(TODAY, -done));
  const session = createSession({
    auth: {
      login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined,
      authedFetch: () => (done < RECENT_DAYS ? Promise.reject(new Network()) : new Promise<Response>(() => undefined)),
    },
    peekTokens: async () => null, now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  const prefs = createMemoryPrefs();
  prefs.set(TODAY_CARDS_PREF, toggleCard(DEFAULT_CARDS, "streak", true));
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><TodayScreen now={() => NOW} /></SessionProvider></PrefsProvider>);
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

it("says once that it is learning, on the hero, when days that make a verdict are missing", async () => {
  await show(7);
  // The stopped first pass stays on Today, says why on each row, and offers another try.
  expect(screen.getByRole("header", { name: "Could not finish fetching" })).toBeTruthy();
  expect(screen.getAllByText("No connection")).toHaveLength(1); // the days; the workout list came in first
  expect(screen.getByLabelText(/^Workouts: /)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  expect(screen.queryByText(/^The last sync did not finish/)).toBeNull(); // the panel says it already
  expect(screen.getByRole("header", { name: "Learning your patterns" })).toBeTruthy(); // 7 days are in, so the hero keeps its learning line
  expect(screen.getByRole("header", { name: "Learning your patterns" })).toBeTruthy();
  expect(screen.getByText("Ready at 8 days.")).toBeTruthy();
  expect(screen.queryByText(/ready at (8|9) days/)).toBeNull(); // not again on each card
  expect(screen.queryByText(/Needs about a week/)).toBeNull();
  expect(screen.queryByText("Streak")).toBeNull(); // no strength session in what is loaded
});

it("opens with a real verdict and no learning line once the first pass is in", async () => {
  await show(RECENT_DAYS);
  expect(screen.getByText("Fetching your last 90 days… 9 of 90")).toBeTruthy();
  expect(screen.queryByText(/Learning your patterns|Needs about a week/)).toBeNull();
  expect(screen.getByRole("header", { name: "Your body is ready." })).toBeTruthy();
  expect(screen.getAllByText("Within typical").length).toBe(2); // the Body Battery and Stress rings (no sleep score in these days)
  expect(screen.getAllByText(/^Within your typical range/).length).toBe(2); // the HRV and resting heart rate tiles
});

it("shows the streak card with its own wait once a strength session is loaded", async () => {
  await show(9, [session(`${TODAY}T08:00:00`, [set(BENCH, 40, 5)])]);
  expect(screen.getByText("Learning your patterns, ready at 90 days")).toBeTruthy();
});

it("needs nothing once the history is in, or enough of it", () => {
  expect(learningText(undefined, PATTERN_READY_DAYS)).toBeNull();
  expect(learningText({ done: 29, total: 90 }, PATTERN_READY_DAYS)).toBe("Learning your patterns, ready at 30 days");
  expect(learningText({ done: 30, total: 90 }, PATTERN_READY_DAYS)).toBeNull();
  expect(signalReadyDays("stress")).toBe(signalReadyDays("hrv") + 1);
});
