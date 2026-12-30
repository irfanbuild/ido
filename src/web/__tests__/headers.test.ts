import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_RELAY_URL } from "../relayUrl.ts";

// public/_headers is the only place the web build's security headers live (Cloudflare Workers static assets).
const text = readFileSync(join(__dirname, "../../../public/_headers"), "utf8");
const header = (name: string): string => {
  const line = text.split("\n").find((l) => l.trim().startsWith(name + ":"));
  if (!line) throw new Error(`no ${name} in public/_headers`);
  return line.trim().slice(name.length + 1).trim();
};
const csp = new Map(header("Content-Security-Policy").split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
  const [name, ...values] = d.split(/\s+/);
  return [name, values] as const;
}));

it("scripts run only from the site: no inline, no eval, no other origin", () => {
  // Cloudflare Web Analytics' beacon is the one outside script, from Cloudflare's fixed origin.
  expect(csp.get("script-src")).toEqual(["'self'", "https://static.cloudflareinsights.com"]);
  expect(csp.get("default-src")).toEqual(["'self'"]);
  expect(csp.get("object-src")).toEqual(["'none'"]);
  expect(csp.get("base-uri")).toEqual(["'none'"]);
  expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
  expect(csp.has("upgrade-insecure-requests")).toBe(true);
});

it("the page may talk to itself, the relay and Cloudflare Web Analytics, and nowhere else", () => {
  expect(csp.get("connect-src")).toEqual(["'self'", DEFAULT_RELAY_URL, "https://relay.getido.app", "https://cloudflareinsights.com"]);
});

it("the only relaxation is inline styles, which react-native-web needs", () => {
  expect(csp.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
  const unsafe = [...csp.entries()].filter(([, v]) => v.some((x) => x.includes("unsafe"))).map(([k]) => k);
  expect(unsafe).toEqual(["style-src"]);
});

it("sets the other headers, and the service worker is never cached", () => {
  expect(header("X-Content-Type-Options")).toBe("nosniff");
  expect(header("Referrer-Policy")).toBe("no-referrer");
  expect(header("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");
  expect(text).toMatch(/^\/sw\.js\n\s+Cache-Control: no-cache$/m);
});

it("the HTML template has no inline script or event handler", () => {
  const html = readFileSync(join(__dirname, "../../../public/index.html"), "utf8");
  expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/i);
  expect(html).not.toMatch(/\son[a-z]+\s*=/i);
});
