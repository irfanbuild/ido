import { RELAY_URL } from "../../web/relayUrl.ts";
import { WORDS } from "../words.web.ts";

const g = globalThis as { window?: unknown };
afterEach(() => { delete g.window; });

it("promises no phone in a browser", () => {
  expect(Object.values(WORDS).join(" ")).not.toMatch(/phone|[\u2013\u2014]/);
});

it("says one short line about the relay by each form, and never where it is", () => {
  expect(WORDS.relayNote).toBe("Sign-in and your data pass through iDo's relay, which keeps no logs or copies.");
  expect(WORDS.keyRelayNote).toBe("Your key and your data pass through iDo's relay, which keeps no logs or copies.");
  const host = new URL(RELAY_URL).host;
  const all = Object.values(WORDS).join(" ");
  expect(all).not.toContain(host);
  expect(all).not.toMatch(/workers\.dev|\.dev\b|https?:/);
});
