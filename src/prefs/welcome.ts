import type { PrefKey } from "./prefs.ts";

// True once the welcome screens were finished or skipped, so they show once. Disconnect keeps it.
export const WELCOME_SEEN_PREF: PrefKey<boolean> = {
  name: "welcomeSeen",
  fallback: false,
  is: (v): v is boolean => typeof v === "boolean",
};
