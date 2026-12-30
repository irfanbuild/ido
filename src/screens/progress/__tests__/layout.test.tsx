// Progress through the whole app in demo mode: on a phone a lift is pushed over the tabs and keeps the
// period; on a wide window it opens beside the list.
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Dimensions } from "react-native";
import RootLayout from "../../../../app/_layout.tsx";
import TabsLayout from "../../../../app/(tabs)/_layout.tsx";
import Progress from "../../../../app/(tabs)/progress.tsx";
import Lift from "../../../../app/lift/[name].tsx";

const before = Dimensions.get("window");
const size = (width: number): void => { Dimensions.set({ window: { width, height: 900, scale: 1, fontScale: 1 } }); };
beforeAll(() => {
  process.env.EXPO_PUBLIC_DEMO = "1";
  jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-02T12:00:00Z"));
});
afterAll(() => { delete process.env.EXPO_PUBLIC_DEMO; size(before.width); jest.restoreAllMocks(); });

const open = async (width: number) => {
  size(width);
  await renderRouter({ _layout: RootLayout, "(tabs)/_layout": TabsLayout, "(tabs)/progress": Progress, "lift/[name]": Lift }, { initialUrl: "/progress" });
  await screen.findByText("Your lifts");
};
const press = (name: RegExp | string) => act(async () => { await fireEvent.press(screen.getByRole("button", { name })); });

it("on a phone: the lift opens over Progress, and a period picked there is kept on Back", async () => {
  await open(390);
  await press(/^Barbell row, 40 to 50/);
  expect(screen).toHavePathname("/lift/ROW~BARBELL_ROW");
  await act(async () => { await fireEvent.press(screen.getAllByText("Month").at(-1)!); });
  await press("Back");
  expect(screen).toHavePathname("/progress");
  expect(screen.getByRole("button", { name: /^Barbell row, 50 to 50 kilograms, Steady/ })).toBeTruthy();
});

it("at 1280 wide: the lift opens in a pane beside the list, selected, in step with the period, and closes", async () => {
  await open(1280);
  await press(/^Barbell row, /);
  expect(screen).toHavePathname("/progress");
  expect(screen.getByTestId("detail-pane")).toBeTruthy();
  expect(screen.getByRole("button", { name: /^Barbell row, / }).props.accessibilityState).toEqual({ selected: true });
  await act(async () => { await fireEvent.press(screen.getAllByText("Month")[0]!); });
  expect(screen.getByText("Started at 50 kg")).toBeTruthy();
  await press("Close");
  expect(screen.queryByTestId("detail-pane")).toBeNull();
});
