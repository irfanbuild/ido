// Whether the line about tiles waiting for Garmin's data was dismissed. It is never shown again. Pure.
import type { PrefKey } from "./prefs.ts";

export const TILES_NOTE_PREF: PrefKey<boolean> = { name: "tilesNoteDismissed", fallback: false, is: (v): v is boolean => typeof v === "boolean" };
