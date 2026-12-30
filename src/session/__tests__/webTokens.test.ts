import { SecureStoreAdapter, type Tokens } from "../../garmin/auth/index.ts";
import { fakeIndexedDb, fakeLocalStorage } from "../../web/__tests__/fakeIdb.ts";
import { openIdbStore } from "../../web/idb.ts";
import { createWebSecureStore } from "../webTokens.ts";

const tokens: Tokens = { accessToken: "a", refreshToken: "r", expiresAt: 123, clientId: "c", displayName: "Sam" };
const noDb = () => openIdbStore("ido-tokens", undefined);

describe("web token store", () => {
  it("keeps tokens in IndexedDB across instances, and clear removes them", async () => {
    const idb = fakeIndexedDb();
    const local = fakeLocalStorage();
    const make = () => new SecureStoreAdapter(createWebSecureStore(() => openIdbStore("ido-tokens", idb.factory), () => local));
    expect(await make().get()).toBeNull();
    await make().set(tokens);
    expect(await make().get()).toEqual(tokens);
    expect(local.data.size).toBe(0);
    await make().clear();
    expect(await make().get()).toBeNull();
    expect(idb.databases.get("ido-tokens")?.size).toBe(0);
  });

  it("uses localStorage when IndexedDB is unavailable", async () => {
    const local = fakeLocalStorage();
    const store = new SecureStoreAdapter(createWebSecureStore(noDb, () => local));
    await store.set(tokens);
    expect(local.data.get("ido.garmin.refreshToken")).toBe("r");
    expect(await store.get()).toEqual(tokens);
    await store.clear();
    expect(local.data.size).toBe(0);
  });

  it("clear also removes a copy left in localStorage", async () => {
    const local = fakeLocalStorage();
    await new SecureStoreAdapter(createWebSecureStore(noDb, () => local)).set(tokens);
    const idb = fakeIndexedDb();
    await new SecureStoreAdapter(createWebSecureStore(() => openIdbStore("ido-tokens", idb.factory), () => local)).clear();
    expect(local.data.size).toBe(0);
  });

  it("keeps tokens in memory when the browser blocks all storage", async () => {
    const store = new SecureStoreAdapter(createWebSecureStore(noDb, () => { throw new Error("SecurityError"); }));
    await store.set(tokens);
    expect(await store.get()).toEqual(tokens);
    await store.clear();
    expect(await store.get()).toBeNull();
  });
});
