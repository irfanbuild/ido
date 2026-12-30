// Someone already signed in when the welcome screens arrived has no `welcomeSeen`: a restore that
// succeeds sets it, so a later Disconnect goes straight to the form.
import { act, renderRouter, screen } from "expo-router/testing-library";
import { View } from "react-native";
import RootLayout from "../../../app/_layout.tsx";
import { MemoryCache } from "../../cache/index.ts";
import { createSession } from "../../session/session.ts";

const mockSaved = new Map<string, string>();
jest.mock("../boot.ts", () => ({ createAppPrefs: () => (jest.requireActual("../prefs.ts") as typeof import("../prefs.ts")).createMemoryPrefs(mockSaved) }));
const mockSession = createSession({
  auth: { login: async () => ({ displayName: "Test User" }), restore: async () => ({ displayName: "Test User" }), logout: async () => undefined, authedFetch: async () => new Response("null", { status: 204 }) },
  peekTokens: async () => null, now: () => Date.parse("2026-12-02T12:00:00Z"),
  openCache: async () => ({ cache: new MemoryCache(), clear: async () => undefined }),
});
jest.mock("../../session/boot.ts", () => ({ createAppSession: () => mockSession }));

it("marks the welcome as seen when a restore succeeds, so Disconnect never shows it", async () => {
  expect(mockSaved.has("welcomeSeen")).toBe(false);
  await renderRouter({ _layout: RootLayout, index: () => <View testID="home" /> }, { initialUrl: "/" });
  expect(await screen.findByTestId("home")).toBeTruthy();
  expect(mockSaved.get("welcomeSeen")).toBe("true");
  await act(async () => { await mockSession.disconnect(); });
  expect(screen.getByText("Connect Garmin")).toBeTruthy();
  expect(screen.queryByText("Skip")).toBeNull();
});
