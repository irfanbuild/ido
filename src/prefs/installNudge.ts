// Whether the "Install iDo" nudge on Today was dismissed or acted on. It is never shown again. Pure.
import type { PrefKey } from "./prefs.ts";

export const INSTALL_NUDGE_PREF: PrefKey<boolean> = { name: "installNudgeDone", fallback: false, is: (v): v is boolean => typeof v === "boolean" };
