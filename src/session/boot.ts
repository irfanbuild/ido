import type { Session } from "./session.ts";

// EXPO_PUBLIC_DEMO=1 skips Garmin and loads made-up data. Metro inlines the literal at bundle time.
export const isDemo = (): boolean => process.env.EXPO_PUBLIC_DEMO === "1";

// Each module is required only when used, so demo mode never evaluates the native sign-in, SecureStore
// or SQLite bindings and a normal start never evaluates the demo data. (Both are still bundled.)
export function createAppSession(): Session {
  if (isDemo()) return (require("../demo/session.ts") as typeof import("../demo/session.ts")).createDemoSession();
  return (require("./native") as typeof import("./native.ts")).createNativeSession(); // no extension: Metro picks native.web.ts in a browser
}
