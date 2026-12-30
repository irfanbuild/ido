import { createMemoryPrefs, createPrefs, type PrefKey } from "../prefs.ts";
import { THEME_PREF } from "../theme.ts";

const LIST: PrefKey<{ ids: string[] }> = {
  name: "list",
  fallback: { ids: [] },
  is: (v): v is { ids: string[] } => Array.isArray((v as { ids?: unknown } | undefined)?.ids),
};

it("gives the fallback until a value is set, then keeps it as JSON", () => {
  const saved = new Map<string, string>();
  const prefs = createMemoryPrefs(saved);
  expect(prefs.get(THEME_PREF)).toBe("system");
  prefs.set(THEME_PREF, "dark");
  prefs.set(LIST, { ids: ["sleep", "hrv"] });
  expect(prefs.get(THEME_PREF)).toBe("dark");
  expect(saved.get("list")).toBe('{"ids":["sleep","hrv"]}');
  const again = createMemoryPrefs(saved);
  expect(again.get(THEME_PREF)).toBe("dark");
  expect(again.get(LIST)).toEqual({ ids: ["sleep", "hrv"] });
  expect(again.get(LIST)).toBe(again.get(LIST)); // a stable snapshot for React
});

it.each(["not json", '"purple"', "42", "null"])("reads a stored %s as the fallback", (raw) => {
  expect(createMemoryPrefs(new Map([["theme", raw]])).get(THEME_PREF)).toBe("system");
});

it("tells subscribers about a set until they leave", () => {
  const prefs = createMemoryPrefs();
  let calls = 0;
  const leave = prefs.subscribe(() => { calls += 1; });
  prefs.set(THEME_PREF, "light");
  leave();
  prefs.set(THEME_PREF, "dark");
  expect(calls).toBe(1);
});

it("keeps working when the store fails", () => {
  const broken = createPrefs({ getItemSync: () => { throw new Error("locked"); }, setItemSync: () => { throw new Error("full"); } });
  expect(broken.get(THEME_PREF)).toBe("system");
  broken.set(THEME_PREF, "dark");
  expect(broken.get(THEME_PREF)).toBe("dark");
});
