// The lift screen over a real session and an in-memory cache.
import { fireEvent, render, screen } from "@testing-library/react-native";
import { MemoryCache } from "../../../cache/index.ts";
import type { StrengthSession } from "../../../garmin/data/types.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { ROW, session as makeSession, set } from "../../../strength/__fixtures__/sessions.ts";
import { weightTicks } from "../LiftChart.tsx";
import { LiftScreen, NO_LIFT_SESSIONS_TEXT } from "../LiftScreen.tsx";

const NOW = Date.parse("2026-12-02T12:00:00Z");
async function show(sessions: StrengthSession[]) {
  const cache = new MemoryCache();
  for (const s of sessions) { await cache.upsertActivities([s.activity]); await cache.replaceStrengthSets(s.activity.id, s.sets); }
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: () => NOW, syncDays: 1, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<SessionProvider session={session}><LiftScreen exerciseKey={ROW} now={() => NOW} /></SessionProvider>);
  await session.start();
}

// 40, 45, 52.5 before the month; 50, 55, 50 inside it.
const ROWS = [["09-14", 40], ["10-12", 45], ["10-26", 52.5], ["11-09", 50], ["11-16", 55], ["11-30", 50]] as const;
const rows = () => ROWS.map(([d, kg]) => makeSession(`2026-${d}T18:00:00`, [set(ROW, kg, 8), set(ROW, kg, 6), set(ROW, kg - 10, 10)]));

it("shows the numbers, the chart with PRs and the sessions newest first", async () => {
  await show(rows());
  expect(await screen.findByText("50 kg")).toBeTruthy();
  expect(screen.getByText("Barbell row")).toBeTruthy();
  expect(screen.getByText("Up 25%")).toBeTruthy();
  expect(screen.getByText("Started at 40 kg")).toBeTruthy();
  expect(screen.getByText("Last session down")).toBeTruthy();
  expect(screen.getByText("No usual range yet")).toBeTruthy();
  expect(screen.queryByText("Within typical")).toBeNull();
  expect(screen.getByLabelText("Top set in kilograms per session: 2026-09-14 40, 2026-10-12 45, 2026-10-26 52.5 (PR), 2026-11-09 50, 2026-11-16 55 (PR), 2026-11-30 50.")).toBeTruthy();
  const listed = screen.getAllByLabelText(/, top set /).map((n) => n.props.accessibilityLabel as string);
  expect(listed).toHaveLength(6);
  expect(listed[0]).toBe("30 Nov, top set 50 kilograms for 8 reps, 3 sets, volume 1,100 kilograms");
  expect(listed[1]).toMatch(/^16 Nov, .*, PR$/);
  expect(screen.getByText("55 kg × 8")).toBeTruthy();
});

it("selecting a row marks the same session on the chart", async () => {
  await show(rows());
  const row = (await screen.findAllByLabelText(/, top set /))[1]!;
  expect(screen.queryByTestId("chart-selected", { includeHiddenElements: true })).toBeNull();
  await fireEvent.press(row);
  expect(screen.getAllByLabelText(/, top set /)[1]!.props.accessibilityState).toEqual({ selected: true });
  expect(screen.getByTestId("chart-selected", { includeHiddenElements: true })).toBeTruthy();
});

it("switches the range, and judges the month by the month's numbers", async () => {
  await show(rows());
  await fireEvent.press(await screen.findByText("Month"));
  expect(await screen.findByText("Steady · 0%")).toBeTruthy();
  expect(screen.getByText("Started at 50 kg")).toBeTruthy();
  expect(screen.getAllByLabelText(/, top set /)).toHaveLength(3);
  await fireEvent.press(screen.getByText("3 months"));
  expect(await screen.findByText("Up 25%")).toBeTruthy();
});

it("shows the trend with 2 sessions, and not enough data with 1", async () => {
  await show(rows().slice(-2));
  expect(await screen.findByText("Down 9%")).toBeTruthy();
  expect(screen.getAllByLabelText(/, top set /)).toHaveLength(2);
});

it("one session: not enough data", async () => {
  await show(rows().slice(-1));
  expect(await screen.findByText("Not enough data")).toBeTruthy();
});

it("says No data for missing reps and volume, never 0", async () => {
  await show([makeSession("2026-11-30T18:00:00", [set(ROW, 50, null)])]);
  expect(await screen.findByLabelText("30 Nov, top set 50 kilograms, reps no data, 1 set, volume No data")).toBeTruthy();
  expect(screen.getByText("Reps: No data")).toBeTruthy();
  expect(screen.getByText("No data")).toBeTruthy();
});

it("says when the range has no session of the lift", async () => {
  await show([]);
  expect(await screen.findByText(NO_LIFT_SESSIONS_TEXT)).toBeTruthy();
});

it("draws gridlines around the weights", () => {
  expect(weightTicks(40, 52.5)).toEqual([35, 40, 45, 50, 55]);
  expect(weightTicks(30, 30)).toEqual([27.5, 30, 32.5]);
});
