// The sign-in on disk: one JSON file, tokens.json, mode 0600, with whichever way in is used (the Garmin
// sign-in's tokens, or a Personal API key's) and which one it is. The password is never in it: it exists in
// memory during `login` and nowhere else. Plugs into the app's own connection module.
import { asTokens, type TokenStore, type Tokens } from "../../../src/garmin/auth/index.ts";
import type { PersonalStore, PersonalTokens } from "../../../src/garmin/auth/personal/index.ts";
import type { MethodStore } from "../../../src/session/connection.ts";
import type { ConnectionMethod } from "../../../src/session/session.ts";
import { readJson, removeFile, writePrivate } from "./files.ts";

interface Saved { method?: ConnectionMethod; garmin?: Tokens; personal?: PersonalTokens }

const asPersonal = (v: unknown): PersonalTokens | null => {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const text = (x: unknown): x is string => typeof x === "string" && x !== "";
  return text(o.apiKey) && text(o.accessToken) && Number.isFinite(o.expiresAt) && text(o.displayName)
    ? { apiKey: o.apiKey, accessToken: o.accessToken, expiresAt: o.expiresAt as number, displayName: o.displayName } : null;
};

export interface FileState {
  garminTokens: TokenStore;
  personalTokens: PersonalStore;
  methods: MethodStore;
  // Saves refreshed Garmin tokens, but only if a Garmin sign-in is still stored: a refresh that was in flight during a
  // logout must not bring the file back. False: nothing stored, nothing written.
  replaceGarmin(tokens: Tokens): Promise<boolean>;
  // Deletes the file: every token and the record of the way in.
  wipe(): Promise<void>;
  path: string;
}

export function createFileState(path: string): FileState {
  // Writes take turns, so two stores changing at once cannot lose each other's change.
  let turn: Promise<unknown> = Promise.resolve();
  const change = (fn: (s: Saved) => Saved | null): Promise<void> => {
    const run = turn.then(async () => {
      const next = fn(((await readJson(path)) as Saved | null) ?? {});
      if (next === null || Object.keys(next).length === 0) await removeFile(path);
      else await writePrivate(path, JSON.stringify(next));
    });
    turn = run.catch(() => undefined);
    return run;
  };
  const read = async (): Promise<Saved> => {
    await turn;
    const v = (await readJson(path)) as Saved | null;
    return v && typeof v === "object" ? v : {};
  };
  let lastRead: string | undefined; // the refresh token this process last read or wrote
  const without = (s: Saved, ...keys: (keyof Saved)[]): Saved => { const o = { ...s }; for (const k of keys) delete o[k]; return o; };
  return {
    path,
    garminTokens: {
      get: async () => { const t = asTokens((await read()).garmin); lastRead = t?.refreshToken; return t; },
      set: (t) => { lastRead = t.refreshToken; return change((s) => ({ ...s, garmin: t })); },
      // A refresh that Garmin refused clears the sign-in. If another process has refreshed since this one last
      // read the tokens, what is stored is newer and valid: it stays. (Logout wipes the file regardless.)
      clear: () => change((s) => (lastRead !== undefined && s.garmin && s.garmin.refreshToken !== lastRead ? s : without(s, "garmin"))),
    },
    personalTokens: {
      get: async () => asPersonal((await read()).personal),
      set: (t) => change((s) => ({ ...s, personal: t })),
      clear: () => change((s) => without(s, "personal")),
    },
    methods: {
      get: async () => ((await read()).method === "personalKey" ? "personalKey" : "garmin"),
      set: (m) => change((s) => ({ ...s, method: m })),
      clear: () => change((s) => without(s, "method")),
    },
    replaceGarmin: async (t) => {
      let applied = false;
      await change((s) => { if (!s.garmin) return s; applied = true; lastRead = t.refreshToken; return { ...s, garmin: t }; });
      return applied;
    },
    wipe: async () => { await turn; await removeFile(path); },
  };
}
