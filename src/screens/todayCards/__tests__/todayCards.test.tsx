// The Today cards screen beside Home, over one set of prefs: what is switched and moved shows on Home.
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { MemoryCache } from "../../../cache/index.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { blank, flatDays, FLAT, NOW, TODAY } from "../../../today/__tests__/helpers.ts";
import { HIDDEN_TEXT, NO_TILES_TEXT, TodayScreen } from "../../today/TodayScreen.tsx";
import { TodayCardsScreen } from "../TodayCardsScreen.tsx";

async function show(o: { saved?: Map<string, string>; readiness?: number; rhr?: null; home?: boolean } = {}) {
  const cache = new MemoryCache();
  const today = { ...blank(TODAY), ...FLAT, ...(o.rhr === null ? { restingHeartRate: null } : {}), trainingReadiness: o.readiness ?? null, trainingReadinessLevel: o.readiness === undefined ? null : "MODERATE" };
  for (const day of [...flatDays(TODAY), today]) await cache.upsertDailySummary(day);
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null"), restore: async () => ({ displayName: "T" }) },
    peekTokens: async () => ({ displayName: "T" }), now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  const saved = o.saved ?? new Map<string, string>();
  await render(
    <PrefsProvider prefs={createMemoryPrefs(saved)}>
      <SessionProvider session={session}>{o.home === false ? null : <TodayScreen now={() => NOW} />}<TodayCardsScreen /></SessionProvider>
    </PrefsProvider>,
  );
  await screen.findByText("Home tiles");
  if (o.home !== false) await screen.findByText("Your body is ready.");
  return { saved };
}

const homeTiles = (): string[] => screen.queryAllByTestId(/^tile-(?!row)/).map((n) => String(n.props.testID).slice(5));
const move = (label: string) => fireEvent.press(screen.getByRole("button", { name: label }));
const flip = (title: string, on: boolean) => fireEvent(screen.getByRole("switch", { name: title }), "valueChange", on);

afterEach(() => { jest.restoreAllMocks(); });

it("switching and moving a tile changes Home at once, and Reset brings the defaults back", async () => {
  const { saved } = await show();
  expect(homeTiles()).toEqual(["hrv", "rhr", "steps"]);
  await flip("Resting heart rate", false);
  await flip("Sleep", true);
  await move("Move Steps up");
  await move("Move Steps up");
  expect(homeTiles()).toEqual(["steps", "hrv", "sleep"]);
  expect(saved.get("todayCards")).toContain('{"key":"rhr","on":false}');
  await fireEvent.press(screen.getByRole("button", { name: "Reset to defaults" }));
  expect(homeTiles()).toEqual(["hrv", "rhr", "steps"]);
});

it("the tiles the rings repeat open their detail when switched on; so does Training Readiness, Garmin's own number", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show({ readiness: 72 });
  for (const title of ["Sleep", "Body Battery", "Stress"]) await flip(title, true);
  expect(homeTiles()).toEqual(["hrv", "rhr", "steps", "readiness", "sleep", "charge", "stress"]);
  await fireEvent.press(screen.getByRole("button", { name: /^Stress\. 30 avg yesterday\. Within your typical range.*Today's is still building/ }));
  expect(push).toHaveBeenLastCalledWith("/signal/stress");
  await fireEvent.press(screen.getByRole("button", { name: /^Body Battery\. 80 peak yesterday\./ }));
  expect(push).toHaveBeenLastCalledWith("/signal/charge");
  await fireEvent.press(screen.getByRole("button", { name: /^Training Readiness\. 72\. Moderate/ }));
  expect(push).toHaveBeenLastCalledWith("/signal/readiness");
});

it("the line shows only for a scored tile that is on with no data, links to Home tiles, and stays dismissed", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  const { saved } = await show({ rhr: null });
  expect(homeTiles()).toEqual(["hrv", "steps"]);
  await fireEvent.press(screen.getByRole("link", { name: HIDDEN_TEXT }));
  expect(push).toHaveBeenCalledWith("/today-cards");
  await flip("Resting heart rate", false);
  expect(screen.queryByText(HIDDEN_TEXT)).toBeNull(); // switched off is not "waiting for data"
  await flip("Resting heart rate", true);
  await fireEvent.press(screen.getByRole("button", { name: "Dismiss this note" }));
  expect(screen.queryByText(HIDDEN_TEXT)).toBeNull();
  expect(saved.get("tilesNoteDismissed")).toBe("true");
});

it("with every tile off, Home says where to choose them and keeps the verdict", async () => {
  await show({ saved: new Map([["todayCards", "[]"]]) });
  expect(screen.getByText(NO_TILES_TEXT)).toBeTruthy();
  expect(screen.getByText("5 of 5 signals are in your usual or better.")).toBeTruthy();
  await flip("Sleep", true);
  expect(screen.queryByText(NO_TILES_TEXT)).toBeNull();
});

it("the ends cannot move further, and Back returns to More", async () => {
  jest.spyOn(router, "canGoBack").mockReturnValue(false);
  const replace = jest.spyOn(router, "replace").mockImplementation(() => undefined);
  await show({ home: false });
  expect(screen.getByRole("button", { name: "Move My Day up" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Move Stress down" })).toBeDisabled();
  await fireEvent.press(screen.getByRole("button", { name: "Back" }));
  expect(replace).toHaveBeenCalledWith("/more");
});
