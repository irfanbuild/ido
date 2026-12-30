// The app's binding: expo-sqlite's key-value store (its own database file, apart from the Garmin cache,
// so Disconnect keeps the chosen look). Only the app imports this file.
import Storage from "expo-sqlite/kv-store";
import { createPrefs, type Prefs } from "./prefs.ts";

export const createNativePrefs = (): Prefs => createPrefs(Storage);
