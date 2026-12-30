import { readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";

const dir = join(__dirname, "..");
const sources = readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);

describe("src/garmin/auth runs in React Native", () => {
  it("has source files to scan", () => expect(sources.length).toBeGreaterThan(5));
  it.each(sources)("%s uses no node: module, Buffer or process", (_f, src) => {
    expect(src).not.toMatch(/["']node:/);
    expect(src).not.toMatch(/\bBuffer\b/);
    expect(src).not.toMatch(/\bprocess\b/);
    const specs = [...src.matchAll(/(?:from|require\()\s*["']([^"']+)["']/g)].map((m) => m[1] ?? "");
    expect(specs.filter((s) => builtinModules.includes(s))).toEqual([]);
  });
  it("imports only relative files and the one pure-JS package", () => {
    const allowed = /^(\.\/.+\.ts|@scure\/base)$/;
    for (const [, src] of sources) for (const m of src.matchAll(/from\s*["']([^"']+)["']/g)) expect(m[1]).toMatch(allowed);
  });
});
