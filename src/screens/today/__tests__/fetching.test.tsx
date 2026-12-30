// Today while the first sync runs behind it: the "Fetching your data" panel, tiles that wait quietly instead of
// saying no data, the slow line, the stopped state with Try again, and "Up to date" when it is in.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { Network, NotSignedIn } from "../../../garmin/auth/index.ts";
import { fakeClock, fakeGarmin, type FakeOptions } from "../../../garmin/data/__fixtures__/fakeGarmin.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { DEFAULT_CARDS, TODAY_CARDS_PREF, toggleCard } from "../../../prefs/todayCards.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { NOW } from "../../../today/__tests__/helpers.ts";
import { SLOW_MS } from "../../login/ui.tsx";
import { FetchingPanel } from "../FetchingPanel.tsx";
import { TodayScreen } from "../TodayScreen.tsx";

// Requests for days before `holdBefore` wait for release(), so the first pass stands part way.
async function show(o: { holdBefore?: string; fake?: FakeOptions; width?: number } = {}) {
  jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: o.width ?? 390, height: 800, scale: 1, fontScale: 1 });
  const clock = fakeClock(NOW);
  const fake = fakeGarmin(clock, o.fake);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  const session = createSession({
    auth: {
      login: async () => ({ displayName: "Test User" }), restore: async () => { throw new NotSignedIn(); }, logout: async () => undefined,
      authedFetch: async (path) => {
        const date = /calendarDate=(\d{4}-\d{2}-\d{2})/.exec(path)?.[1];
        if (o.holdBefore && date && date < o.holdBefore) await gate;
        return fake.authedFetch(path);
      },
    },
    peekTokens: async () => null, now: () => NOW, clock, openCache: async () => ({ cache: new MemoryCache(), clear: async () => undefined }),
  });
  const prefs = createMemoryPrefs();
  prefs.set(TODAY_CARDS_PREF, toggleCard(DEFAULT_CARDS, "readiness", true));
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><TodayScreen now={() => NOW} /></SessionProvider></PrefsProvider>);
  await settle(); // the restore finds no sign in
  void session.signIn({ username: "me@example.com", password: "pw" });
  return { session, release: () => release() };
}
const settle = () => act(async () => { if ("clock" in setTimeout) await jest.advanceTimersByTimeAsync(0); else await new Promise((r) => setTimeout(r, 0)); });
const days = (n: number) => screen.findByRole("progressbar", { name: `${n} of 9 days` });
const rowText = (key: string) => screen.getByTestId(`fetch-${key}`).props.accessibilityLabel as string;
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

it("shows the panel with the first days landing, tiles loading quietly, and Up to date when it is in", async () => {
  const { release } = await show({ holdBefore: "2026-11-30" });
  expect(await days(3)).toBeTruthy(); // 12-02, 12-01 and 11-30 are in; the rest wait
  expect(screen.getByRole("header", { name: "Fetching your data" })).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "3 of 9 days" })).toBeTruthy();
  expect(rowText("workouts")).toMatch(/^Workouts: \d+ workouts?$/);
  expect(rowText("days")).toBe("Sleep, heart, stress and steps: 3 of 9 days");
  // The newest 5 days as cards, newest first: the 3 in have their sleep and steps, the other 2 wait quietly.
  expect(screen.getAllByTestId("day-in")).toHaveLength(3);
  expect(screen.getAllByTestId("day-waiting")).toHaveLength(2);
  expect(screen.getByLabelText(/^Wed 2 Dec: sleep \d+h \d+m, steps 1,002$/)).toBeTruthy();
  // What is in shows; what is not yet says Loading, never "no data".
  expect(screen.getByRole("header", { name: "Learning your patterns" })).toBeTruthy();
  expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
  expect(screen.queryByText(/no data/i)).toBeNull();
  expect(screen.queryByText("Last synced never")).toBeNull();
  expect(screen.getByText("Syncing…")).toBeTruthy();
  release();
  expect(await screen.findByText("Up to date", {}, { timeout: 15_000 })).toBeTruthy();
  expect(screen.queryByRole("header", { name: "Fetching your data" })).toBeNull();
  expect(screen.queryByText(/Fetching your last 90 days/)).toBeNull(); // the old bar does not repeat the panel
});

it("fills the tiles as days land, and no Loading is left once it is in", async () => {
  const { release } = await show({ holdBefore: "2026-11-30" });
  expect(await days(3)).toBeTruthy();
  expect(screen.getByTestId("tile-hrv")).toBeTruthy(); // from the days in
  release();
  await screen.findByText("Up to date", {}, { timeout: 15_000 });
  expect(screen.queryByText("Loading…")).toBeNull();
});

it("never looks dead: the slow line speaks after a stall, and starts again with each day", async () => {
  jest.useFakeTimers();
  const { release } = await show({ holdBefore: "2026-11-30" });
  await settle();
  expect(screen.getByTestId("slow-line").props.accessibilityLiveRegion).toBe("polite"); // there from the start, empty
  expect(screen.queryByText("This can take a few minutes.")).toBeNull();
  await act(async () => { await jest.advanceTimersByTimeAsync(SLOW_MS); });
  expect(screen.getByText("This can take a few minutes.")).toBeTruthy();
  release();
  await settle();
});

it("a stopped pass says why on each row that is not done, and Try again fetches the rest", async () => {
  let down = true;
  await show({ fake: { override: (p) => { if (down && p.includes("calendarDate=2026-11-28")) throw new Network(); return undefined; } } });
  expect(await screen.findByRole("header", { name: "Could not finish fetching" })).toBeTruthy();
  expect(await days(4)).toBeTruthy();
  expect(rowText("days")).toBe("Sleep, heart, stress and steps: No connection");
  expect(screen.getAllByTestId("day-in")).toHaveLength(4);
  // The hero says what is going on, not "Wear your watch overnight".
  expect(screen.queryByText(/Wear your watch/)).toBeNull();
  expect(rowText("workouts")).toMatch(/^Workouts: \d+ workouts?$/);
  down = false;
  await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Try again" })); });
  expect(await screen.findByText("Up to date", {}, { timeout: 15_000 })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("a sign in lost mid pass leaves the tabs for the form, not a stuck panel", async () => {
  const { session } = await show({ fake: { override: (p) => { if (p.includes("calendarDate=2026-11-30")) throw new NotSignedIn(); return undefined; } } });
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); }); // up for a moment, then Garmin refuses
  expect(session.state.kind).toBe("signedOut");
  expect(screen.queryByTestId("today-scroll")).toBeNull();
});

it.each([[390, 3], [1280, 5]])("lays the panel out for %i wide: %i day cards to a row, nothing cut short", async (width, perRow) => {
  await show({ holdBefore: "2026-11-30", width });
  await days(3);
  const panel = screen.getByTestId("fetching-panel");
  expect(panel).toHaveStyle({ width: "100%", maxWidth: 560, padding: 16 });
  expect(panel.parent!).toHaveStyle({ paddingHorizontal: 12, alignItems: "center" }); // 12 either side of it on a phone, centred when capped
  for (const key of ["days", "workouts"]) expect(screen.getByTestId(`fetch-${key}`)).toHaveStyle({ minHeight: 36 });
  // Five cards, each a fixed share of the row so the last row does not stretch: 31% is three across, 18.5% five.
  const cards = [...screen.getAllByTestId("day-in"), ...screen.getAllByTestId("day-waiting")];
  expect(cards).toHaveLength(5);
  for (const card of cards) expect(card).toHaveStyle({ flexBasis: perRow === 5 ? "18.5%" : "31%", flexGrow: 0 });
  // Sleep and date at 17, steps at 15, weekday at 13: no line limit and no font cap, so large text wraps instead of cutting.
  const size = (t: { props: Record<string, any> }) => Number((Array.isArray(t.props.style) ? Object.assign({}, ...(t.props.style as object[]).flat()) : t.props.style as { fontSize: number }).fontSize);
  for (const text of [screen.getByText("Sleep, heart, stress and steps"), ...screen.getAllByText("1,002"), ...screen.getAllByText("Wed")]) {
    expect(text.props.numberOfLines).toBeUndefined();
    expect(text.props.maxFontSizeMultiplier).toBeUndefined();
  }
  expect(size(screen.getAllByText("1,002")[0]!)).toBeGreaterThanOrEqual(15);
  expect(size(screen.getByText("Sleep, heart, stress and steps"))).toBeGreaterThanOrEqual(16);
});

const running = { done: 5, total: 9, workouts: 2, cards: [] };

it("says Up to date when the pass ends well, and not when a later step failed (that is said under the hero instead)", async () => {
  const { rerender } = await render(<FetchingPanel progress={running} onRetry={() => undefined} />);
  await rerender(<FetchingPanel progress={undefined} onRetry={() => undefined} />);
  expect(screen.getByText("Up to date")).toBeTruthy();
  await screen.unmount();

  const second = await render(<FetchingPanel progress={running} onRetry={() => undefined} />);
  await second.rerender(<FetchingPanel progress={undefined} error={new Network()} onRetry={() => undefined} />);
  expect(screen.queryByText("Up to date")).toBeNull();
  expect(screen.queryByTestId("fetching-panel")).toBeNull();
});

it("reads the title out once it changes: the title is a polite live region from the first moment", async () => {
  const { rerender } = await render(<FetchingPanel progress={running} onRetry={() => undefined} />);
  const before = screen.getByRole("header", { name: "Fetching your data" });
  expect(before.props.accessibilityLiveRegion).toBe("polite");
  await rerender(<FetchingPanel progress={{ ...running, failed: true }} error={new Network()} onRetry={() => undefined} />);
  expect(screen.getByRole("header", { name: "Could not finish fetching" }).props.accessibilityLiveRegion).toBe("polite");
});

it("a pass that stopped before any day shows the stopped line under the hero, never Wear your watch", async () => {
  await show({ fake: { override: (p) => { if (p.includes("calendarDate=2026-12-02")) throw new Network(); return undefined; } } });
  expect(await screen.findByRole("header", { name: "Could not finish fetching" })).toBeTruthy();
  expect(screen.getByRole("header", { name: "Getting your first days" })).toBeTruthy();
  expect(screen.getByText("Your numbers appear here once the fetch finishes.")).toBeTruthy();
  expect(screen.queryByText(/Wear your watch/)).toBeNull();
  expect(screen.queryByText(/Not enough history yet/)).toBeNull();
});

it("a day not yet in shows … while the pass runs, and a dash read out as not fetched yet once it has stopped", async () => {
  const cards = [{ date: "2026-12-02", loaded: true, sleepSeconds: 27_900, steps: 8_000 }, { date: "2026-12-01", loaded: false, sleepSeconds: null, steps: null }];
  const { rerender } = await render(<FetchingPanel progress={{ ...running, cards }} onRetry={() => undefined} />);
  expect(screen.getByLabelText("Tue 1 Dec: still loading")).toBeTruthy();
  expect(screen.getAllByText("…")).toHaveLength(2);
  await rerender(<FetchingPanel progress={{ ...running, cards, failed: true }} error={new Network()} onRetry={() => undefined} />);
  expect(screen.getByLabelText("Tue 1 Dec: not fetched yet")).toBeTruthy();
  expect(screen.queryByText("…")).toBeNull();
  expect(screen.getAllByText("–")).toHaveLength(2);
  expect(screen.getByLabelText("Wed 2 Dec: sleep 7h 45m, steps 8,000")).toBeTruthy();
});
