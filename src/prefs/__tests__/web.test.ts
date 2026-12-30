import { fakeLocalStorage } from "../../web/__tests__/fakeIdb.ts";
import { createNativePrefs } from "../native.web.ts";
import { THEME_PREF } from "../theme.ts";

afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });
const install = (value: PropertyDescriptor) => Object.defineProperty(globalThis, "localStorage", { configurable: true, ...value });

it("keeps a setting in localStorage under iDo's prefix", () => {
  const local = fakeLocalStorage();
  install({ value: local });
  createNativePrefs().set(THEME_PREF, "dark");
  expect(local.data.get(`ido.pref.${THEME_PREF.name}`)).toBe('"dark"');
  expect(createNativePrefs().get(THEME_PREF)).toBe("dark");
});

it("falls back quietly when the browser blocks storage", () => {
  install({ get: () => { throw new Error("SecurityError"); } });
  const prefs = createNativePrefs();
  expect(prefs.get(THEME_PREF)).toBe(THEME_PREF.fallback);
  prefs.set(THEME_PREF, "light");
  expect(prefs.get(THEME_PREF)).toBe("light");
});
