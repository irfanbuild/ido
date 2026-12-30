// The browser bindings, picked by Metro in place of native.ts: Garmin through the relay (a page cannot
// call Garmin itself), tokens and cache in the browser's own storage. See docs/architecture.md, "Web".
import { IdbCache, CACHE_DB_NAME } from "../cache/idbCache.ts";
import { MemoryCache } from "../cache/index.ts";
import { createGarminAuth, SecureStoreAdapter } from "../garmin/auth/index.ts";
import { createPersonalAuth, SecureStorePersonalAdapter } from "../garmin/auth/personal/index.ts";
import { createConnection, createMethodStore } from "./connection.ts";
import { createRelayClient } from "../relay/client.ts";
import { openIdbStore } from "../web/idb.ts";
import { RELAY_URL } from "../web/relayUrl.ts";
import { createSession, type CacheHandle, type Session } from "./session.ts";
import { createWebAuth, REQUEST_TIMEOUT_MS, type Locks } from "./webAuth.ts";
import { createTabSignal } from "./webTabs.ts";
import { createWebSecureStore } from "./webTokens.ts";

export const TOKEN_DB_NAME = "ido-tokens";

// The display name of whoever the cached days belong to, kept beside them.
const OWNER_KEY = "owner";

export interface WebCacheHandle extends CacheHandle { reload(): Promise<void> }

// Without IndexedDB the data lasts as long as the tab; Sync now fetches it again after a reload.
export async function openWebCache(): Promise<WebCacheHandle> {
  try {
    const saved = await IdbCache.open(await openIdbStore(CACHE_DB_NAME));
    return { cache: saved, clear: () => saved.clear(), reload: () => saved.reload() };
  } catch {
    const handle: WebCacheHandle = { cache: new MemoryCache(), clear: async () => { handle.cache = new MemoryCache(); }, reload: async () => undefined };
    return handle;
  }
}

export function createNativeSession(): Session {
  const tokens = createWebSecureStore(() => openIdbStore(TOKEN_DB_NAME), () => globalThis.localStorage);
  const store = new SecureStoreAdapter(tokens);
  // The abort ends a hung request itself, which the auth module's one refresh at a time waits on.
  const relay = createRelayClient(RELAY_URL, (url, init) => fetch(url, { ...init, signal: timeoutSignal(REQUEST_TIMEOUT_MS) }));
  const garmin = createGarminAuth({
    fetch: relay.fetch, store, cookies: relay.jar,
    randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)), now: () => Date.now(),
  });
  // A Personal API key goes through the same relay.
  const personalTokens = new SecureStorePersonalAdapter(tokens);
  const personal = createPersonalAuth({ fetch: relay.fetch, store: personalTokens, now: () => Date.now() });
  const methods = createMethodStore(tokens);
  const connection = createConnection({ garmin, personal, methods, garminTokens: store, personalTokens });
  let opening: Promise<WebCacheHandle> | undefined;
  const openCache = (): Promise<WebCacheHandle> => (opening ??= openWebCache());
  const tabs = createTabSignal();
  const auth = createWebAuth({
    auth: connection, tokens, tabs, way: { stored: methods.get, tidy: connection.tidy },
    cache: {
      async owner() {
        const handle = await openCache();
        await handle.reload();
        return handle.cache.getSyncState(OWNER_KEY);
      },
      async handOver(name) {
        const handle = await openCache();
        await handle.clear();
        await handle.cache.setSyncState(OWNER_KEY, name);
      },
    },
    locks: (globalThis.navigator as { locks?: Locks } | undefined)?.locks,
    // Asks the browser not to evict iDo's data when space runs short. It may say no.
    signedIn: () => { void globalThis.navigator?.storage?.persist?.().catch(() => undefined); },
  });
  const session = createSession({ auth, peekTokens: () => connection.peek(), now: () => Date.now(), openCache });
  tabs.onOtherTab(() => session.drop());
  return session;
}

// AbortSignal.timeout needs Safari 16; older browsers get the same from a controller and a timer.
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}
