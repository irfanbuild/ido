// The real bindings: the Garmin sign-in over SecureStore, the native cookie jar and expo-crypto's
// random bytes, and the on-device SQLite cache. Only the app imports this file.
import { getRandomBytes } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { SqliteCache } from "../cache/index.ts";
import { ExpoSqliteDriver } from "../cache/drivers/expo-sqlite.ts";
import { createGarminAuth, PlatformCookieJar, SecureStoreAdapter } from "../garmin/auth/index.ts";
import { createPersonalAuth, SecureStorePersonalAdapter } from "../garmin/auth/personal/index.ts";
import { createConnection, createMethodStore } from "./connection.ts";
import { createSession, type Session } from "./session.ts";

const TABLES = ["strength_sets", "activities", "daily_summary", "sync_state"];

export function createNativeSession(): Session {
  const store = new SecureStoreAdapter(SecureStore);
  const garmin = createGarminAuth({
    fetch: (url, init) => fetch(url, init), store, cookies: new PlatformCookieJar(),
    randomBytes: (n) => getRandomBytes(n), now: () => Date.now(),
  });
  const personalTokens = new SecureStorePersonalAdapter(SecureStore);
  const personal = createPersonalAuth({ fetch: (url, init) => fetch(url, init), store: personalTokens, now: () => Date.now() });
  const auth = createConnection({ garmin, personal, methods: createMethodStore(SecureStore), garminTokens: store, personalTokens });
  return createSession({
    auth, peekTokens: () => auth.peek(), now: () => Date.now(),
    async openCache() {
      const driver = await ExpoSqliteDriver.open();
      const cache = await SqliteCache.open(driver);
      return { cache, clear: () => driver.transaction(async () => { for (const t of TABLES) await driver.run(`DELETE FROM ${t}`); }) };
    },
  });
}
