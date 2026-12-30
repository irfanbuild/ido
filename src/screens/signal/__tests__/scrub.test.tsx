// Picking a day on the chart: touch, keys for screen readers, the period tabs and swipe, and the day view.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { MemoryCache } from "../../../cache/index.ts";
import { addDays } from "../../../garmin/data/dates.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { blank, days, FLAT, NOW, TODAY } from "../../../today/__tests__/helpers.ts";
import { SignalScreen } from "../SignalScreen.tsx";

const day = (b: number): string => addDays(TODAY, -b);
// 40 days of HRV 50, a low one three days ago and none two days ago.
const summaries = [...days(TODAY, 40, (i) => ({ ...FLAT, ...(i === 37 ? { hrvLastNightAvg: 44 } : i === 38 ? { hrvLastNightAvg: null } : {}) })), { ...blank(TODAY), ...FLAT }];

async function show(onClose?: () => void) {
  const cache = new MemoryCache();
  for (const s of summaries) await cache.upsertDailySummary(s);
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<SessionProvider session={session}><SignalScreen signal="hrv" now={() => NOW} {...(onClose ? { onClose } : {})} /></SessionProvider>);
  await screen.findByTestId("chart");
  await fireEvent(screen.getByTestId("chart"), "layout", { nativeEvent: { layout: { width: 700 } } }); // 100 to a day
}

let clock = 0;
const event = (startX: number, x: number) => {
  clock += 1;
  const bank = { touchActive: true, startPageX: startX, startPageY: 0, startTimeStamp: 1, currentPageX: x, currentPageY: 0, currentTimeStamp: clock, previousPageX: startX, previousPageY: 0, previousTimeStamp: clock - 1 };
  return { nativeEvent: { locationX: x, locationY: 0 }, touchHistory: { numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: clock, touchBank: [bank] } };
};
const chart = () => screen.getByTestId("chart");
const tap = (x: number) => act(async () => { chart().props.onResponderGrant(event(x, x)); chart().props.onResponderRelease(event(x, x)); });
const drag = (from: number, to: number) => act(async () => {
  chart().props.onResponderGrant(event(from, from));
  chart().props.onResponderMove(event(from, to));
  chart().props.onResponderRelease(event(from, to));
});
const header = () => screen.getByTestId("detail-header").props.accessibilityLabel as string;
const action = (actionName: string) => fireEvent(chart(), "accessibilityAction", { nativeEvent: { actionName } });

afterEach(() => { jest.restoreAllMocks(); });

it("a tap picks the day and the header follows; a tap on the picked day opens it", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show();
  expect(header()).toBe("HRV status. 50 ms. Within your usual. Usual range 47–52. Wed 2 Dec");
  await tap(350); // the fourth of seven: three days ago
  expect(header()).toBe("HRV status. 44 ms. 4 ms well below your usual. Usual range 48–52. A short night, stress or a hard session often does this. Sun 29 Nov");
  expect(screen.getByText("A short night, stress or a hard session often does this.")).toBeTruthy();
  expect(push).not.toHaveBeenCalled();
  await tap(360);
  expect(push).toHaveBeenCalledWith({ pathname: "/day", params: { date: day(3) } });
});

it("a drag moves through the days, past the edges and over a day without data", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show();
  await drag(650, -200);
  expect(header()).toContain("Thu 26 Nov");
  await drag(20, 460); // the fifth column has no data: the day after it is as close as the day before
  expect(header()).toContain("Tue 1 Dec");
  expect(push).not.toHaveBeenCalled();
});

it("screen reader actions step a day at a time, skip gaps and open the day", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show();
  await action("decrement");
  await action("decrement");
  expect(header()).toContain("Sun 29 Nov");
  await action("increment");
  expect(header()).toContain("Tue 1 Dec");
  await action("activate");
  expect(push).toHaveBeenCalledWith({ pathname: "/day", params: { date: day(1) } });
});

it("tabs and arrows change the period, keeping the picked day while the period holds it", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show();
  await fireEvent.press(screen.getByRole("button", { name: "Next period" }));
  expect(screen.getByLabelText(/^HRV status, last 4 weeks/)).toBeTruthy();
  await act(async () => { chart().props.onAccessibilityTap(); });
  expect(push).toHaveBeenLastCalledWith({ pathname: "/day", params: { date: TODAY } });
  await fireEvent.press(screen.getByRole("tab", { name: "3 Months" }));
  expect(screen.getByRole("button", { name: "Next period" }).props.accessibilityState.disabled).toBe(true);
  for (let i = 0; i < 12; i++) await action("decrement");
  const early = header();
  await fireEvent.press(screen.getByRole("button", { name: "Previous period" }));
  expect(header()).toBe(early);
  await fireEvent.press(screen.getByRole("button", { name: "Previous period" })); // a week does not hold it
  expect(header()).toContain("Wed 2 Dec");
  expect(screen.getByRole("button", { name: "Previous period" }).props.accessibilityState.disabled).toBe(true); // Week is the first chart
  await act(async () => { screen.getByTestId("periods-swipe").props.onResponderRelease(event(0, 200)); });
  expect(push).toHaveBeenCalledTimes(1); // a swipe never opens the day
  const day = screen.getByRole("link", { name: "Day ›" });
  expect(day.props.accessibilityState?.selected).toBeUndefined();
  await fireEvent.press(day);
  expect(push).toHaveBeenLastCalledWith({ pathname: "/day", params: { date: TODAY } });
});

it("beside Home the day view opens in the pane and goes back to the chart", async () => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show(() => undefined);
  await tap(350);
  await tap(350);
  expect(await screen.findByTestId("day-hrv")).toBeTruthy();
  expect(screen.getByText("Sun 29 Nov")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Next day" }));
  expect(screen.getByText("Mon 30 Nov")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Back" }));
  expect(header()).toContain("Sun 29 Nov");
  expect(push).not.toHaveBeenCalled();
});
