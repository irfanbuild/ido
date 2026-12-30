// One AuthPort over the two ways in: the Garmin sign-in and a Personal API key. Which one is in use is
// stored with the tokens, so a restart picks the right one. Tokens from before there was a choice have
// no record and are the Garmin sign-in's.
import type { GarminAuth, SecureStoreLike, TokenStore } from "../garmin/auth/index.ts";
import type { PersonalAuth, PersonalStore } from "../garmin/auth/personal/index.ts";
import type { AuthPort, ConnectionMethod, Who } from "./session.ts";

export const METHOD_KEY = "ido.method";

export interface MethodStore {
  get(): Promise<ConnectionMethod>;
  set(method: ConnectionMethod): Promise<void>;
  clear(): Promise<void>;
}
export const createMethodStore = (store: SecureStoreLike): MethodStore => ({
  get: async () => ((await store.getItemAsync(METHOD_KEY)) === "personalKey" ? "personalKey" : "garmin"),
  set: (method) => store.setItemAsync(METHOD_KEY, method),
  clear: () => store.deleteItemAsync(METHOD_KEY),
});

export interface ConnectionDeps {
  garmin: GarminAuth;
  personal: PersonalAuth;
  methods: MethodStore;
  garminTokens: Pick<TokenStore, "get">;
  personalTokens: Pick<PersonalStore, "get">;
}
export interface Connection extends AuthPort {
  connectKey(key: string): Promise<Who>;
  // What is stored, for a start with no network. Never a token or the key.
  peek(): Promise<{ displayName: string; method: ConnectionMethod } | null>;
  // Drops whatever the way not in use has stored.
  tidy(): Promise<void>;
}

export function createConnection({ garmin, personal, methods, garminTokens, personalTokens }: ConnectionDeps): Connection {
  let using: ConnectionMethod | undefined;
  const method = async (): Promise<ConnectionMethod> => (using ??= await methods.get());
  // After a way in has worked: record it and drop what the other one had stored. A failed drop does
  // not undo the sign-in; Sign out removes both.
  async function entered(next: ConnectionMethod, who: { displayName: string }): Promise<Who> {
    await (next === "garmin" ? personal : garmin).logout().catch(() => undefined);
    await methods.set(next);
    using = next;
    return { displayName: who.displayName, method: next };
  }
  return {
    login: async (credentials, getMfaCode) => entered("garmin", await garmin.login(credentials, getMfaCode)),
    connectKey: async (key) => entered("personalKey", await personal.connect(key)),
    async restore() {
      using = await methods.get();
      const who = await (using === "personalKey" ? personal : garmin).restore();
      return { displayName: who.displayName, method: using };
    },
    authedFetch: async (path) => ((await method()) === "personalKey" ? personal.authedFetch(path) : garmin.authedFetch(path)),
    async logout() {
      // One after the other, and both tried even if one fails.
      const failures: unknown[] = [];
      for (const way of [personal, garmin]) await way.logout().catch((e: unknown) => failures.push(e));
      if (failures.length > 0) throw failures[0];
      await methods.clear();
      using = undefined;
    },
    async tidy() {
      await ((await methods.get()) === "garmin" ? personal : garmin).logout();
    },
    async peek() {
      const m = await methods.get();
      const saved = await (m === "personalKey" ? personalTokens : garminTokens).get();
      return saved ? { displayName: saved.displayName, method: m } : null;
    },
  };
}
