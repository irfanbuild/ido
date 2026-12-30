import { isDemo } from "../session/boot.ts";
import { createMemoryPrefs, type Prefs } from "./prefs.ts";

// Demo mode writes nothing to the phone. The native store is required only when used (see session/boot.ts).
export function createAppPrefs(): Prefs {
  if (isDemo()) return createMemoryPrefs();
  return (require("./native") as typeof import("./native.ts")).createNativePrefs(); // no extension: Metro picks native.web.ts in a browser
}
