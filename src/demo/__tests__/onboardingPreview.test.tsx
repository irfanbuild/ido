// The dev-only preview of the connect flow, through the whole app: welcome, sign in, a refused sign in,
// the code, the first sync, Today. And it needs demo mode: the flag alone changes nothing.
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import RootLayout from "../../../app/_layout.tsx";
import TabsLayout from "../../../app/(tabs)/_layout.tsx";
import Today from "../../../app/(tabs)/index.tsx";
import More from "../../../app/(tabs)/more.tsx";
import Progress from "../../../app/(tabs)/progress.tsx";
import { createAppSession } from "../../session/boot.ts";
import { PREVIEW_DAY_MS, PREVIEW_HISTORY_DAY_MS, PREVIEW_WAIT_MS } from "../onboarding.ts";
import { createDemoSession } from "../session.ts";

const mockNative = { native: true };
jest.mock("../../session/native.ts", () => ({ createNativeSession: () => mockNative }));

beforeEach(() => { jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network is stubbed to fail")); });
afterEach(() => {
  delete process.env.EXPO_PUBLIC_DEMO;
  delete process.env.EXPO_PUBLIC_ONBOARDING_PREVIEW;
  jest.restoreAllMocks();
});

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const signIn = async (email: string) => {
  await fireEvent.changeText(screen.getByLabelText("Garmin email"), email);
  await fireEvent.changeText(screen.getByLabelText("Garmin password"), "not-a-real-password");
  await fireEvent.press(screen.getByText("Sign in"));
};

it("walks every state with no network and ends on the demo Today", async () => {
  process.env.EXPO_PUBLIC_DEMO = "1";
  process.env.EXPO_PUBLIC_ONBOARDING_PREVIEW = "1";
  await renderRouter({ _layout: RootLayout, "(tabs)/_layout": TabsLayout, "(tabs)/index": Today, "(tabs)/progress": Progress, "(tabs)/more": More }, { initialUrl: "/" });
  await fireEvent.press(await screen.findByText("Skip"));
  await signIn("error@example.com");
  expect(screen.getByText("Signing in to Garmin…")).toBeTruthy();
  await pass(PREVIEW_WAIT_MS);
  expect(screen.getByRole("alert")).toHaveTextContent(/username or password/);
  await signIn("me@example.com");
  await pass(PREVIEW_WAIT_MS);
  await fireEvent.changeText(screen.getByLabelText("Verification code"), "123456");
  await fireEvent.press(screen.getByText("Verify"));
  await pass(PREVIEW_WAIT_MS);
  expect(screen.getByRole("progressbar", { name: "0 of 9 days" })).toBeTruthy();
  await pass(PREVIEW_DAY_MS * 3);
  expect(screen.getByRole("progressbar", { name: "3 of 9 days" })).toBeTruthy();
  await pass(PREVIEW_DAY_MS * 7);
  expect(await screen.findByTestId("today-scroll")).toBeTruthy();
  expect(screen.getByText("Fetching your last 90 days… 9 of 90")).toBeTruthy();
  await pass(PREVIEW_HISTORY_DAY_MS * 82);
  expect(screen.queryByText(/Fetching your last 90 days/)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("is off in demo mode without the flag", async () => {
  const session = createDemoSession();
  await session.start();
  expect(session.state.kind).toBe("connected");
});

it("is off outside demo mode, whatever the flag says", () => {
  process.env.EXPO_PUBLIC_ONBOARDING_PREVIEW = "1";
  expect(createAppSession()).toBe(mockNative);
});
