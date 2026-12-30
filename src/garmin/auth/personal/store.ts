// What a Personal API key connection keeps: the key itself (there is no refresh token, so it is
// needed to get the next bearer token), the current bearer, its expiry and the display name.
import type { SecureStoreLike } from "../tokens.ts";

export interface PersonalTokens {
  apiKey: string;
  accessToken: string;
  expiresAt: number; // ms since epoch
  displayName: string;
}

export interface PersonalStore {
  get(): Promise<PersonalTokens | null>;
  set(tokens: PersonalTokens): Promise<void>;
  clear(): Promise<void>;
}

export const PERSONAL_FIELDS = ["apiKey", "accessToken", "expiresAt", "displayName"] as const;
const name = (field: string): string => `ido.personal.${field}`;

// One key per value, as SecureStoreAdapter does for the Garmin sign-in's tokens.
export class SecureStorePersonalAdapter implements PersonalStore {
  private store: SecureStoreLike;
  constructor(store: SecureStoreLike) { this.store = store; }
  async get(): Promise<PersonalTokens | null> {
    const out: Record<string, string> = {};
    for (const f of PERSONAL_FIELDS) {
      const v = await this.store.getItemAsync(name(f));
      if (v === null || v === "") return null;
      out[f] = v;
    }
    const expiresAt = Number(out.expiresAt);
    if (!Number.isFinite(expiresAt)) return null;
    return { apiKey: out.apiKey!, accessToken: out.accessToken!, expiresAt, displayName: out.displayName! };
  }
  async set(t: PersonalTokens): Promise<void> {
    for (const f of PERSONAL_FIELDS) await this.store.setItemAsync(name(f), String(t[f]));
  }
  async clear(): Promise<void> {
    for (const f of PERSONAL_FIELDS) await this.store.deleteItemAsync(name(f));
  }
}
