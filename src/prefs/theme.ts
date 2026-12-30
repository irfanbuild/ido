import type { PrefKey } from "./prefs.ts";

export const THEME_CHOICES = ["system", "dark", "light"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

export const THEME_PREF: PrefKey<ThemeChoice> = {
  name: "theme",
  fallback: "system",
  is: (v): v is ThemeChoice => (THEME_CHOICES as readonly unknown[]).includes(v),
};
