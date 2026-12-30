// The two layouts through the whole app in demo mode: a phone, with tiles two to a row, tabs along the
// bottom and details over Home; a wide window, with the rail, more tiles per row and the detail beside it.
import { act, fireEvent, renderRouter, screen, within } from "expo-router/testing-library";
import { Dimensions, StyleSheet } from "react-native";
import RootLayout from "../../../../app/_layout.tsx";
import TabsLayout from "../../../../app/(tabs)/_layout.tsx";
import Today from "../../../../app/(tabs)/index.tsx";
import Day from "../../../../app/day.tsx";
import Signal from "../../../../app/signal/[key].tsx";
import { isWide, paneWidth, tileColumns } from "../../layout.ts";

const before = Dimensions.get("window");
const size = (width: number): void => { Dimensions.set({ window: { width, height: 900, scale: 1, fontScale: 1 } }); };
beforeAll(() => {
  process.env.EXPO_PUBLIC_DEMO = "1";
  jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-02T12:00:00Z"));
});
afterAll(() => { delete process.env.EXPO_PUBLIC_DEMO; size(before.width); jest.restoreAllMocks(); });

const open = async (width: number) => {
  size(width);
  await renderRouter({ _layout: RootLayout, "(tabs)/_layout": TabsLayout, "(tabs)/index": Today, day: Day, "signal/[key]": Signal }, { initialUrl: "/" });
  await screen.findByTestId("tile-hrv");
  await screen.findByTestId("tile-streak");
};
const perRow = (): number[] => screen.getAllByTestId("tile-row").map((row) => within(row).queryAllByTestId(/^tile-/).length);
const press = (label: RegExp | string) => act(async () => { await fireEvent.press(screen.getByLabelText(label)); });

it("picks the columns by the room the grid has", () => {
  expect([360, 899, 900, 1279, 1280, 1440].map((w) => tileColumns(w))).toEqual([2, 2, 3, 3, 4, 4]);
  expect([390, 900, 1000, 1279, 1280, 1440, 1720].map((w) => tileColumns(w, true))).toEqual([2, 2, 2, 2, 2, 3, 4]);
  expect([899, 900].map(isWide)).toEqual([false, true]);
  expect([900, 1280, 1920].map(paneWidth)).toEqual([320, 410, 440]);
});

it("on a phone: two tiles to a row, the bar along the bottom, and a tap goes to the detail", async () => {
  await open(390);
  expect(perRow()).toEqual([2, 2, 1]);
  expect(screen.getByTestId("tab-bar")).toBeTruthy();
  expect(screen.queryByTestId("tab-rail")).toBeNull();
  await press(/^HRV status\./);
  expect(screen).toHavePathname("/signal/hrv");
  expect(screen.queryByTestId("detail-pane")).toBeNull();
});

it.each([[1000, 3, 2], [1280, 4, 2], [1440, 4, 3]])("at %i wide: the rail, %i to a row, %i beside the open pane", async (width, columns, beside) => {
  await open(width);
  expect(screen.getByTestId("tab-rail")).toBeTruthy();
  expect(screen.queryByTestId("tab-bar")).toBeNull();
  expect(perRow()[0]).toBe(columns);
  expect(screen.queryByTestId("detail-pane")).toBeNull();

  await press(/^HRV status\./);
  const pane = () => screen.getByTestId("detail-pane");
  expect(screen).toHavePathname("/");
  expect(StyleSheet.flatten(pane().props.style).width).toBe(paneWidth(width));
  expect(await within(pane()).findByText("What it came with")).toBeTruthy();
  expect(within(pane()).getByRole("header", { name: "HRV status" })).toBeTruthy();
  expect(perRow()[0]).toBe(beside);
  expect(screen.getByTestId("tile-hrv").props.accessibilityState).toEqual({ selected: true });
  expect(screen.getByTestId("tile-hrv")).toBeTruthy(); // Home stays

  await press(/^Sleep\. 83\./); // a ring
  expect(await within(pane()).findByRole("header", { name: "Sleep" })).toBeTruthy();
  await press(/^My Day\./);
  expect(await within(pane()).findByText("Strength training")).toBeTruthy();
  await press(/^Streak\./);
  expect(await within(pane()).findByRole("header", { name: "Badges" })).toBeTruthy();
  await press("Close");
  expect(screen.queryByTestId("detail-pane")).toBeNull();
  expect(screen).toHavePathname("/");
});

it("a window made narrow forgets the selection", async () => {
  await open(1280);
  await press(/^HRV status\./);
  expect(screen.getByTestId("detail-pane")).toBeTruthy();
  await act(async () => { size(600); });
  expect(screen.queryByTestId("detail-pane")).toBeNull();
  await act(async () => { size(1280); });
  expect(screen.queryByTestId("detail-pane")).toBeNull();
});
