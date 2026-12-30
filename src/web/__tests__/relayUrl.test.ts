import { checkRelayUrl, DEFAULT_RELAY_URL } from "../relayUrl.ts";

it("takes https, and http only for this machine", () => {
  expect(checkRelayUrl(undefined)).toBe(DEFAULT_RELAY_URL);
  expect(checkRelayUrl("")).toBe(DEFAULT_RELAY_URL);
  expect(checkRelayUrl("https://relay.example.com")).toBe("https://relay.example.com");
  expect(checkRelayUrl("http://localhost:8788")).toBe("http://localhost:8788");
  expect(checkRelayUrl("http://127.0.0.1:8788")).toBe("http://127.0.0.1:8788");
  for (const bad of ["http://relay.example.com", "http://localhost.example.com", "http://127.0.0.1.example.com", "ftp://relay.example.com"]) {
    expect(() => checkRelayUrl(bad)).toThrow("https");
  }
  expect(() => checkRelayUrl("relay.example.com")).toThrow();
});
