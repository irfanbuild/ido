// The Badges screen over a real session and an in-memory cache: nothing yet, and some earned.
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { StyleSheet } from "react-native";
import { MemoryCache } from "../../../cache/index.ts";
import type { StrengthSession } from "../../../garmin/data/types.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { BENCH, session as makeSession, set } from "../../../strength/__fixtures__/sessions.ts";
import { BadgeScreen } from "../BadgeScreen.tsx";
import { BadgesScreen, NO_SESSIONS_TEXT } from "../BadgesScreen.tsx";
import { RING_R, ringArc } from "../ring.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z"); // a Wednesday
async function show(sessions: StrengthSession[], node: React.ReactElement = <BadgesScreen now={() => NOW} />) {
  const cache = new MemoryCache();
  for (const s of sessions) { await cache.upsertActivities([s.activity]); await cache.replaceStrengthSets(s.activity.id, s.sets); }
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<SessionProvider session={session}>{node}</SessionProvider>);
  await session.start();
}

it("no sessions: five badges in progress, a calm note, no week strip", async () => {
  await show([]);
  expect(await screen.findByText(NO_SESSIONS_TEXT)).toBeTruthy();
  expect(screen.getByText("0 / 10 sessions")).toBeTruthy();
  expect(screen.getByText("0 / 50 sessions")).toBeTruthy();
  expect(screen.getByText("0 / 7 weeks")).toBeTruthy();
  expect(screen.getByText("0.00× / 2× first week")).toBeTruthy();
  expect(screen.getByText("0 / 1 PR")).toBeTruthy();
  expect(screen.queryByText("Earned")).toBeNull();
  expect(screen.queryByText("Last 8 weeks")).toBeNull();
});

it("earned badges show their date, the rest their fraction, and the last 8 weeks", async () => {
  // Ten sessions: three a week for the weeks of 9, 16 and 23 November, then one this week. The last lifts heavier.
  const days = ["09", "11", "13", "16", "18", "20", "23", "25", "27", "30"];
  await show(days.map((d, i) => makeSession(`2026-11-${d}T18:00:00`, [set(BENCH, i === 9 ? 50 : 40, 5)])));
  expect(await screen.findByLabelText("Ten sessions. Earned 30 Nov")).toBeTruthy();
  expect(screen.getByLabelText("First PR. Earned 30 Nov")).toBeTruthy();
  expect(screen.getByLabelText("Fifty sessions. In progress, 10 of 50 sessions, 20 percent")).toBeTruthy();
  expect(screen.getByLabelText("Steady. In progress, 3 of 7 weeks, 43 percent")).toBeTruthy();
  expect(screen.getByText("Last 8 weeks")).toBeTruthy();
  expect(screen.getByLabelText("Week of 23 Nov: Met")).toBeTruthy();
  expect(screen.getByLabelText("Week of 30 Nov: In progress")).toBeTruthy();
  expect(screen.getByLabelText("Week of 2 Nov: No data")).toBeTruthy();
});

it("a badge row is a button that opens the badge", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show([]);
  await fireEvent.press(await screen.findByRole("button", { name: /^Fifty sessions/ }));
  expect(push).toHaveBeenCalledWith({ pathname: "/badge/[key]", params: { key: "fifty" } });
  push.mockRestore();
});

it("the badge screen shows the rule, the fraction and the projection, or the earning session", async () => {
  const days = ["09", "11", "13", "16", "18", "20", "23", "25", "27", "30"];
  const sessions = days.map((d) => makeSession(`2026-11-${d}T18:00:00`, [set(BENCH, 40, 5)]));
  await show(sessions, <BadgeScreen id="fifty" now={() => NOW} />);
  expect(await screen.findByText("Log 50 strength workouts.")).toBeTruthy();
  expect(screen.getByText("10 of 50 sessions")).toBeTruthy();
  expect(screen.getByText("20%")).toBeTruthy();
  expect(screen.getByText(/^At your pace of 2\.9 sessions a week, about 14 weeks: around /)).toBeTruthy();
});

it("an earned badge screen names the date and the session", async () => {
  const days = ["09", "11", "13", "16", "18", "20", "23", "25", "27", "30"];
  await show(days.map((d) => makeSession(`2026-11-${d}T18:00:00`, [set(BENCH, 40, 5)])), <BadgeScreen id="ten" now={() => NOW} />);
  expect(await screen.findByText("Earned Mon 30 Nov")).toBeTruthy();
  expect(screen.getByText("Workout: Strength workout, Mon 30 Nov, 1 set.")).toBeTruthy();
});

it("a short week after the first session reads as missed, and Back leaves", async () => {
  const back = jest.spyOn(router, "replace").mockImplementation(() => undefined);
  jest.spyOn(router, "canGoBack").mockReturnValue(false);
  await show([makeSession("2026-11-17T18:00:00", [set(BENCH, 40, 5)])]);
  expect(await screen.findByLabelText("Week of 23 Nov: Not met")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Back"));
  expect(back).toHaveBeenCalledWith("/");
  jest.restoreAllMocks();
});

describe("progress ring", () => {
  const circle = 2 * Math.PI * RING_R;
  it("the arc is exactly the fraction of the circle", () => {
    for (const part of [0.25, 36 / 50, 6 / 7, 1.66 / 2]) {
      expect(ringArc(part).circumference).toBeCloseTo(circle, 9);
      expect(ringArc(part).arc / ringArc(part).circumference).toBeCloseTo(part, 9);
    }
    expect([ringArc(36 / 50).percent, ringArc(6 / 7).percent]).toEqual([72, 86]);
  });
  it("stays inside 0 to 100, and never reads 100% short of the target", () => {
    expect(ringArc(-1)).toMatchObject({ arc: 0, percent: 0 });
    expect(ringArc(2).percent).toBe(100);
    expect(ringArc(2).arc).toBeCloseTo(circle, 9);
    expect(ringArc(0.999).percent).toBe(99);
  });
  it("fills each badge's bar exactly to its fraction", async () => {
    await show([makeSession("2026-11-17T18:00:00", [set(BENCH, 40, 5)])]);
    expect(await screen.findByText("10%")).toBeTruthy(); // 1 of 10 sessions
    const width = (id: string) => StyleSheet.flatten(screen.getByTestId(`fill-${id}`, { includeHiddenElements: true }).props.style).width;
    expect([width("ten"), width("fifty"), width("first-pr")]).toEqual(["10%", "2%", "0%"]);
  });
  it("draws the badge screen's arc with butt caps", async () => {
    await show([makeSession("2026-11-17T18:00:00", [set(BENCH, 40, 5)])], <BadgeScreen id="ten" now={() => NOW} />);
    expect(await screen.findByText("10%")).toBeTruthy();
    const arcs = screen.getAllByTestId("ring-arc", { includeHiddenElements: true });
    expect(Number(arcs[0]!.props.strokeDasharray[0])).toBeCloseTo(circle / 10, 6);
    expect([undefined, 0]).toContain(arcs[0]!.props.strokeLinecap);
  });
});
