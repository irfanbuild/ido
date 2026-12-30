import { SecureStoreAdapter, asTokens, type Tokens } from "../index.ts";

const tokens: Tokens = {
  accessToken: "AT", refreshToken: "RT", expiresAt: 1_800_000_000_000, clientId: "CID", displayName: "Test User",
};

describe("SecureStoreAdapter", () => {
  it("round trips, one key per token", async () => {
    const map = new Map<string, string>();
    const s = new SecureStoreAdapter({
      getItemAsync: async (k) => map.get(k) ?? null,
      setItemAsync: async (k, v) => void map.set(k, v),
      deleteItemAsync: async (k) => void map.delete(k),
    });
    expect(await s.get()).toBeNull();
    await s.set(tokens);
    expect(map.size).toBe(5);
    expect(await s.get()).toEqual(tokens);
    await s.clear();
    expect(map.size).toBe(0);
    expect(await s.get()).toBeNull();
  });
});

describe("asTokens", () => {
  it("accepts only a complete current token set", () => {
    expect(asTokens(tokens)).toEqual(tokens);
    expect(asTokens({ ...tokens, clientId: "" })).toBeNull();
    expect(asTokens({ ...tokens, expiresAt: "soon" })).toBeNull();
    expect(asTokens(null)).toBeNull();
  });
});
