/**
 * @jest-environment ./test-setup/tz-environment.cjs
 */
// "Today" is the phone's local date, checked in a zone ahead of UTC and one behind it.
import { render, screen, waitFor } from "@testing-library/react-native";
import { MemoryCache, SYNC_KEYS } from "../../cache/index.ts";
import { createDemoSession } from "../../demo/session.ts";
import { addDays, localDateOf } from "../../garmin/data/dates.ts";
import { createMemoryPrefs } from "../../prefs/prefs.ts";
import { PrefsProvider } from "../../prefs/provider.tsx";
import { DEFAULT_CARDS, TODAY_CARDS_PREF, toggleCard } from "../../prefs/todayCards.ts";
import { BadgesScreen } from "../../screens/badges/BadgesScreen.tsx";
import { ProgressScreen } from "../../screens/progress/ProgressScreen.tsx";
import { TodayScreen } from "../../screens/today/TodayScreen.tsx";
import { session as makeSession, set } from "../../strength/__fixtures__/sessions.ts";
import { blank, flatDays, FLAT } from "../../today/__tests__/helpers.ts";
import { evaluateToday } from "../../today/index.ts";
import { SessionProvider } from "../provider.tsx";
import { createSession } from "../session.ts";

declare const setTimeZone: (zone: string) => void;

const CASES = [
  // 01:30 Friday in Kuala Lumpur is still Thursday in UTC.
  { zone: "Asia/Kuala_Lumpur", clock: "2026-12-25T01:30:00+08:00", today: "2026-12-25", line: "2 of 3 this week. 3 days left, 1 to go." },
  // 22:00 Thursday in Los Angeles is already Friday in UTC.
  { zone: "America/Los_Angeles", clock: "2026-12-24T22:00:00-08:00", today: "2026-12-24", line: "2 of 3 this week. 4 days left, 1 to go." },
];

// Three sessions last week (a streak) and two this week.
const SESSIONS = ["14", "16", "18", "21", "23"].map((d) => makeSession(`2026-12-${d}T19:00:00`, [set("SQUAT/BARBELL_BACK_SQUAT", 60, 5)]));

describe.each(CASES)("in $zone", ({ zone, clock, today, line }) => {
  const now = () => Date.parse(clock);
  beforeAll(() => setTimeZone(zone));

  async function connected() {
    const cache = new MemoryCache();
    for (const s of [...flatDays(today), { ...blank(today), ...FLAT }]) await cache.upsertDailySummary(s);
    for (const s of SESSIONS) {
      await cache.upsertActivities([s.activity]);
      await cache.replaceStrengthSets(s.activity.id, s.sets);
    }
    const paths: string[] = [];
    const session = createSession({
      auth: {
        login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined,
        authedFetch: async (p) => { paths.push(p); return new Response(p.includes("activitylist") ? "[]" : "null"); },
      },
      peekTokens: async () => null, now, openCache: async () => ({ cache, clear: async () => undefined }),
    });
    await session.start();
    return { session, cache, paths };
  }

  it("reads the local date off the clock", () => {
    expect(localDateOf(now())).toBe(today);
  });

  it("Today shows today's numbers and counts the streak from the local day", async () => {
    const { session, cache } = await connected();
    const view = evaluateToday(await cache.getDailySummaries({ from: "0000-01-01", to: "9999-12-31" }), now())!;
    expect([view.today, view.shown, view.label]).toEqual([today, today, null]);
    const readRange = jest.spyOn(session, "readRange");
    const prefs = createMemoryPrefs();
    prefs.set(TODAY_CARDS_PREF, toggleCard(DEFAULT_CARDS, "streak", true)); // off by default
    await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><TodayScreen now={now} /></SessionProvider></PrefsProvider>);
    expect(await screen.findByText(line)).toBeTruthy();
    expect(screen.queryByText("Yesterday's data")).toBeNull();
    expect(readRange).toHaveBeenCalledWith({ from: addDays(today, -90), to: today });
  });

  it("Progress and Badges end their ranges today", async () => {
    const { session } = await connected();
    const read = jest.spyOn(session, "strengthSessions");
    await render(<SessionProvider session={session}><ProgressScreen now={now} /></SessionProvider>);
    await waitFor(() => expect(read).toHaveBeenCalledWith({ from: "0000-01-01", to: today }));
    read.mockClear();
    await render(<SessionProvider session={session}><BadgesScreen now={now} /></SessionProvider>);
    await waitFor(() => expect(read).toHaveBeenCalledWith({ from: "0000-01-01", to: today }));
  });

  it("the sync range ends today", async () => {
    const { session, cache, paths } = await connected();
    await cache.setSyncState(SYNC_KEYS.lastSyncedDate, addDays(today, -1));
    await session.syncNow();
    expect(await cache.getSyncState(SYNC_KEYS.lastSyncedDate)).toBe(today);
    const asked = paths.flatMap((p) => p.match(/\d{4}-\d{2}-\d{2}/g) ?? []).sort();
    expect(asked.at(-1)).toBe(today);
  }, 120_000);

  it("the demo data ends today", async () => {
    const demo = createDemoSession(now);
    await demo.start();
    const { summaries } = await demo.readRange({ from: "0000-01-01", to: "9999-12-31" });
    expect(summaries.map((s) => s.date).sort().at(-1)).toBe(today);
  });
});
