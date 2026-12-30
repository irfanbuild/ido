// What a signed-in session keeps: Garmin DI OAuth2 tokens, the DI client id they were issued to
// (refresh must use the same one) and the display name. No password, no OAuth1 token, no consumer key.
export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // ms since epoch
  clientId: string; // the DI client id that issued the tokens
  displayName: string;
}

export interface TokenStore {
  get(): Promise<Tokens | null>;
  set(tokens: Tokens): Promise<void>;
  clear(): Promise<void>;
}

// The shape of Expo SecureStore, so this folder needs no Expo dependency.
export interface SecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export const TOKEN_FIELDS = ["accessToken", "refreshToken", "expiresAt", "clientId", "displayName"] as const;

// A stored value is used only if every field is present with the right type, so tokens written
// by an older version of this module read as "not signed in".
export function asTokens(v: unknown): Tokens | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  for (const f of TOKEN_FIELDS) if (f === "expiresAt" ? !Number.isFinite(o[f]) : typeof o[f] !== "string" || o[f] === "") return null;
  return { accessToken: o.accessToken as string, refreshToken: o.refreshToken as string, expiresAt: o.expiresAt as number, clientId: o.clientId as string, displayName: o.displayName as string };
}

// One key per token, to stay under SecureStore's value size advice.
export class SecureStoreAdapter implements TokenStore {
  private store: SecureStoreLike;
  constructor(store: SecureStoreLike) { this.store = store; }
  async get(): Promise<Tokens | null> {
    const out: Record<string, unknown> = {};
    for (const f of TOKEN_FIELDS) {
      const v = await this.store.getItemAsync(`ido.garmin.${f}`);
      if (v === null) return null;
      out[f] = f === "expiresAt" ? Number(v) : v;
    }
    return asTokens(out);
  }
  async set(t: Tokens): Promise<void> {
    for (const f of TOKEN_FIELDS) await this.store.setItemAsync(`ido.garmin.${f}`, String(t[f]));
  }
  async clear(): Promise<void> {
    // Also removes keys an older version of this module wrote.
    for (const f of [...TOKEN_FIELDS, "oauth1Token", "oauth1Secret", "consumerKey", "consumerSecret"]) await this.store.deleteItemAsync(`ido.garmin.${f}`);
  }
}
