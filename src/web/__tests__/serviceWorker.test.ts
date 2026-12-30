import { canRegister, registerServiceWorker, SW_URL, type SwEnv } from "../serviceWorker.ts";

function env(over: Partial<SwEnv> = {}): SwEnv & { calls: Array<[string, unknown]> } {
  const calls: Array<[string, unknown]> = [];
  return {
    production: true, protocol: "https:", hostname: "getido.app",
    serviceWorker: { register: async (url, options) => { calls.push([url, options]); return {}; } },
    calls, ...over,
  };
}

it("registers /sw.js at the root for a production https page", async () => {
  const e = env();
  expect(await registerServiceWorker(e)).toBe(true);
  expect(e.calls).toEqual([[SW_URL, { scope: "/" }]]);
});

it("allows localhost and 127.0.0.1 over http, nothing else over http", () => {
  expect(canRegister(env({ protocol: "http:", hostname: "localhost" }))).toBe(true);
  expect(canRegister(env({ protocol: "http:", hostname: "127.0.0.1" }))).toBe(true);
  expect(canRegister(env({ protocol: "http:", hostname: "getido.app" }))).toBe(false);
  expect(canRegister(env({ protocol: "http:", hostname: "localhost.example.com" }))).toBe(false);
  expect(canRegister(env({ protocol: "file:", hostname: "" }))).toBe(false);
});

it("skips development builds and browsers without service workers", async () => {
  const dev = env({ production: false });
  expect(await registerServiceWorker(dev)).toBe(false);
  expect(dev.calls).toEqual([]);
  expect(await registerServiceWorker(env({ serviceWorker: undefined }))).toBe(false);
});

it("a failed registration is not an error", async () => {
  const e = env({ serviceWorker: { register: async () => { throw new Error("blocked"); } } });
  expect(await registerServiceWorker(e)).toBe(false);
});

it("registerOnLoad does nothing outside a production browser page", () => {
  const { registerOnLoad } = require("../serviceWorker.ts") as typeof import("../serviceWorker.ts");
  expect(() => registerOnLoad()).not.toThrow(); // jest runs with NODE_ENV=test and no browser
});
