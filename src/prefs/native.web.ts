// The browser's binding, picked by Metro in place of native.ts: localStorage, under its own prefix, so
// Disconnect keeps the chosen look. A blocked localStorage throws on use, which createPrefs absorbs.
import type { createNativePrefs as createPhonePrefs } from "./native.ts";
import { createPrefs, type Prefs } from "./prefs.ts";

const PREFIX = "ido.pref.";

export const createNativePrefs = ((): Prefs => createPrefs({
  getItemSync: (key) => localStorage.getItem(PREFIX + key),
  setItemSync: (key, value) => localStorage.setItem(PREFIX + key, value),
})) satisfies typeof createPhonePrefs;
