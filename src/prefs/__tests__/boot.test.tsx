// The app's prefs: the phone's key-value store, and memory only in demo mode.
import { createAppPrefs } from "../boot.ts";
import { THEME_PREF } from "../theme.ts";

const mockSaved = new Map<string, string>();
jest.mock("expo-sqlite/kv-store", () => ({
  __esModule: true,
  default: { getItemSync: (k: string) => mockSaved.get(k) ?? null, setItemSync: (k: string, v: string) => void mockSaved.set(k, v) },
}));

afterEach(() => { delete process.env.EXPO_PUBLIC_DEMO; mockSaved.clear(); });

it("keeps the choice in the phone's key-value store", () => {
  createAppPrefs().set(THEME_PREF, "dark");
  expect(createAppPrefs().get(THEME_PREF)).toBe("dark");
  expect(mockSaved.get("theme")).toBe('"dark"');
});

it("writes nothing to the phone in demo mode", () => {
  process.env.EXPO_PUBLIC_DEMO = "1";
  createAppPrefs().set(THEME_PREF, "dark");
  expect(mockSaved.size).toBe(0);
});
