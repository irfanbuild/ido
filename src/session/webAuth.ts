// What a browser adds around the Garmin sign-in, which is used unchanged: one tab at a time on the calls
// that may refresh the tokens, and the clean slate a sign-in or disconnect needs across tabs.
import { Network } from "../garmin/auth/index.ts";
import type { AuthPort, ConnectionMethod, Who } from "./session.ts";
import type { TabSignal } from "./webTabs.ts";

export const REFRESH_LOCK = "ido-refresh";

export interface Locks {
  request<T>(name: string, run: () => Promise<T>): Promise<T>;
}

// A relay call that never answers must not hold the lock, or every other tab waits behind it.
// Each relay request ends after REQUEST_TIMEOUT_MS. A locked call can make up to three in a row (a 401,
// the refresh, the retry), so the lock gives up only after all three could have run: releasing it while
// a refresh is still in flight would let two tabs refresh at once.
export const REQUEST_TIMEOUT_MS = 30_000;
export const LOCK_TIMEOUT_MS = 3 * REQUEST_TIMEOUT_MS + 10_000;

export interface WebAuthDeps {
  auth: AuthPort;
  tokens: { adopt(): Promise<void>; newGeneration(): Promise<void> };
  tabs: TabSignal;
  // Whose data the cache holds, read fresh from the browser's store. `handOver` empties it for someone else.
  cache: { owner(): Promise<string | null>; handOver(name: string): Promise<void> };
  locks: Locks | undefined; // navigator.locks, where the browser has it
  signedIn(): void;
  // Which way in is stored now, and dropping whatever the other one left (connection.ts).
  way?: { stored(): Promise<ConnectionMethod>; tidy(): Promise<void> };
  lockTimeoutMs?: number;
}

export function createWebAuth({ auth, tokens, tabs, cache, locks, signedIn, way, lockTimeoutMs = LOCK_TIMEOUT_MS }: WebAuthDeps): AuthPort {
  const inTime = <T>(run: () => Promise<T>): Promise<T> => new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Network()), lockTimeoutMs);
    run().then(resolve, reject).finally(() => clearTimeout(timer));
  });
  // Two tabs refreshing at once would spend the same refresh token, and the loser is signed out. Under
  // the lock the second one reads the tokens the first just stored. Restore and every data call can
  // refresh inside the auth module, so they all take it.
  const alone = <T>(run: () => Promise<T>): Promise<T> => (locks ? locks.request(REFRESH_LOCK, () => inTime(run)) : inTime(run));
  // Nobody sees another person's days: if the cache is not this person's, the other tabs are stopped and
  // it is emptied. The same person keeps their history.
  const own = async (name: string, owner: string | null): Promise<void> => {
    if (owner === name) return;
    await tokens.newGeneration();
    tabs.announce();
    await cache.handOver(name);
  };
  // Nothing changes until Garmin accepts the password or the key, so a mistyped one costs nothing.
  const enter = async (connect: () => Promise<Who>): Promise<Who> => {
    await tokens.adopt();
    const before = await way?.stored();
    const who = await connect();
    try {
      // Another way in: stop the other tabs, so none writes the old one's tokens back.
      if (way && before !== who.method) {
        await tokens.newGeneration();
        tabs.announce();
        await way.tidy(); // and anything one wrote before it was stopped
      }
      await own(who.displayName, await cache.owner());
    } catch (error) {
      await auth.logout().catch(() => undefined); // no new tokens beside someone else's data
      throw error;
    }
    signedIn();
    return who;
  };
  const connectKey = auth.connectKey;
  return {
    login: (credentials, getMfaCode) => enter(() => auth.login(credentials, getMfaCode)),
    ...(connectKey ? { connectKey: (key: string) => enter(() => connectKey(key)) } : {}),
    // Checked here too, for a tab closed between storing the tokens and emptying the cache. A cache with no
    // owner is emptied and named without stopping the other tabs: without IndexedDB that is every load.
    restore: async () => {
      const who = await alone(() => auth.restore());
      const owner = await cache.owner();
      if (owner === null) await cache.handOver(who.displayName);
      else await own(who.displayName, owner);
      return who;
    },
    authedFetch: (path) => alone(() => auth.authedFetch(path)),
    async logout() {
      await tokens.newGeneration(); // no tab can write tokens from here on
      await auth.logout(); // rejects if the tokens could not be removed
      tabs.announce();
    },
  };
}
