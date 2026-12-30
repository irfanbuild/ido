import { describe, expect, it } from "vitest";
import { checkWorkflow, unusualCharacters } from "../src/permissions.ts";

const ok = (text: string) => expect(checkWorkflow("w.yml", text), text).toEqual([]);
const bad = (text: string) => expect(checkWorkflow("w.yml", text).length, text).toBeGreaterThan(0);

describe("checkWorkflow", () => {
  it("passes read-only and none scopes", () => {
    ok("on: pull_request\npermissions:\n  contents: read\n  pull-requests: read\njobs:\n  a:\n    permissions:\n      contents: none\n");
    ok("on: push\npermissions: read-all\n");
    ok("on: push\npermissions: {}\n");
    ok("on: push\npermissions: { contents: read, 'checks': \"none\" }\n");
    ok("on: push\n# permissions: write-all (comment)\npermissions:\n  contents: read # contents: write\n");
  });

  it("fails any write scope, at workflow or job level", () => {
    bad("on: push\npermissions:\n  contents: write\n");
    bad("on: push\npermissions:\n  contents: read\njobs:\n  a:\n    permissions:\n      contents: \"write\"\n");
    bad("on: push\npermissions: write-all\n");
    bad("on: push\npermissions: { contents: write }\n");
    bad("on: push\npermissions:\n  contents: read\njobs:\n  a:\n    permissions: write-all\n");
    bad("on: push\n\"permissions\":\n  'contents': write\n");
  });

  it("fails a workflow with no top-level permissions block", () => {
    bad("on: push\njobs:\n  a:\n    permissions:\n      contents: read\n");
    bad("on: push\njobs: {}\n");
  });

  it("fails closed on YAML it cannot follow", () => {
    bad("on: push\nx: &w write\npermissions:\n  contents: *w\n");
    bad("on: push\npermissions:\n  <<: *base\n");
    bad("on: push\npermissions: !!map { contents: write }\n");
    bad('{"on": "push", "permissions": {"contents": "write"}}\n');
    bad('on: push\npermissions:\n  contents: read\n"perm\\u0069ssions": write-all\n');
    bad("on: push\npermissions:\n  contents:\n    nested: write\n");
    bad("on: push\nx: { permissions: write-all }\npermissions:\n  contents: read\n");
    bad("on: push\npermissions:\n  contents: read\n---\non: push\n");
    bad("on: push\npermissions:\n  contents: read\npermissions:\n  contents: read\n"); // duplicate key
    bad("on: push\npermissions:\n  contents: read\n? [a, b]\n: c\n"); // complex key
    bad("on: push\npermissions:\n  contents: read\n  contents: write\n"); // duplicate scope
    bad("on: push\npermissions:\n  contents: read\n  ]bad\n");
  });

  // The reviewer's live payload (review of b076832): GitHub honoured this explicit key
  // and issued a write token. The old line reader passed it.
  it("fails write scopes hidden behind YAML explicit keys", () => {
    const explicitJob = [
      "on: pull_request",
      "permissions:",
      "  contents: read",
      "jobs:",
      "  probe:",
      "    runs-on: ubuntu-latest",
      "    ? permissions",
      "    :",
      "      contents: write",
      "    steps:",
      "      - run: true",
      "",
    ].join("\n");
    bad(explicitJob);
    expect(checkWorkflow("w.yml", explicitJob)[0]?.line).toBe(9);
    bad("on: push\n? permissions\n: write-all\n");
    bad("on: push\n? permissions\n:\n  contents: write\n");
    bad("on: push\n? \"permissions\"\n: { contents: write }\n");
    bad('on: push\npermissions: read-all\njobs:\n  a:\n    ? "perm\\u0069ssions"\n    : write-all\n');
    bad("on: push\npermissions:\n  ? contents\n  : write\n");
    bad("on: push\nPermissions: write-all\npermissions: read-all\n");
    bad("on: push\npermissions: read-all\njobs:\n  a:\n    permissions:\n      contents: write\n");
    bad("on: push\npermissions: read-all\njobs:\n  a:\n    permissions: |\n      write-all\n");
    // A read-only explicit key is still fine: the check reads the parsed tree, not the layout.
    ok("on: push\n? permissions\n:\n  contents: read\n");
  });

  // The reviewer's live payloads (review of 83b7bc4): the `yaml` package keeps these inside
  // a comment, GitHub ends the line there, and the job got a write token. The fix is to
  // reject the characters before parsing.
  const sepPayload = (sep: string) =>
    ["on: pull_request", "permissions:", "  contents: read", "jobs:", "  probe:", `    runs-on: ubuntu-latest # x${sep}    permissions: write-all`, "    steps:", "      - run: true", ""].join("\n");

  it("fails line separators that hide a permissions key in a comment (NEL, LS, PS)", () => {
    for (const [name, sep] of [["NEL U+0085", "\u0085"], ["LS U+2028", "\u2028"], ["PS U+2029", "\u2029"]] as const) {
      const r = checkWorkflow("w.yml", sepPayload(sep));
      expect(r.length, name).toBeGreaterThan(0);
      expect(r[0]?.message, name).toContain(name.split(" ")[1]);
      expect(r[0]?.line, name).toBe(6);
    }
  });

  it("fails control characters, a lone CR and a BOM after the start", () => {
    for (const sep of ["\u000b", "\u000c", "\r", "\u0000", "\u0001", "\u001b", "\u007f", "\u0080", "\u009f", "\ufeff"]) bad(sepPayload(sep));
    bad("on: push\npermissions:\n  contents: read\n\ufeff");
    bad("on: push\r\npermissions:\r\n  contents: read\r\n# lone\rcr\r\n");
  });

  it("allows tab, LF, CRLF and a BOM at the start", () => {
    ok("on: push\npermissions:\n  contents: read\n# a\ttab\n");
    ok("on: push\r\npermissions:\r\n  contents: read\r\n");
    ok("\ufeffon: push\npermissions:\n  contents: read\n");
    ok("on: push\npermissions:\n  contents: read\n# smart quotes \u2019 and accents \u00e9 are fine\n");
  });

  it("lists every offending character with its line", () => {
    const found = unusualCharacters("a\nb\u2028c\nd\u0085\r\ne\r");
    expect(found.map((f) => f.line)).toEqual([2, 3, 4]);
    expect(unusualCharacters("\ufeffa\tb\r\nc\n")).toEqual([]);
  });

  it("passes this repo's own workflows", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const dir = new URL("../../../.github/workflows/", import.meta.url);
    const names = readdirSync(dir).filter((n) => /\.ya?ml$/.test(n));
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) ok(readFileSync(new URL(n, dir), "utf8"));
  });
});
