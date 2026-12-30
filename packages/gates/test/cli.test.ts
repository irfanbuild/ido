import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REQUIRED_PATTERNS } from "../src/protected.ts";

// Runs the real CLI against a fake GitHub API on localhost.
const cli = join(import.meta.dirname, "../src/cli.ts");
const SHA = "0123456789abcdef0123456789abcdef01234567";
let workflows: Record<string, string> = { "ok.yml": "on: push\npermissions:\n  contents: read\n" };
let pr = { body: "", changed_files: 1, files: [{ filename: "README.md" }] as { filename: string; previous_filename?: string }[] };
let userStatus = 200;
let userType = "User";
let server: ReturnType<typeof createServer>;
let url = "";
let dir = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    const u = req.url ?? "";
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (u.startsWith("/repos/o/r/pulls/7/files")) return send(200, pr.files);
    if (u === "/repos/o/r/pulls/7") return send(200, { body: pr.body, changed_files: pr.changed_files, head: { sha: SHA } });
    if (u === `/repos/o/r/contents/.github/workflows?ref=${SHA}`) return send(200, Object.keys(workflows).map((n) => ({ name: n, path: `.github/workflows/${n}`, type: "file" })));
    const wf = /^\/repos\/o\/r\/contents\/\.github\/workflows\/([^?]+)\?ref=(.*)$/.exec(u);
    if (wf && wf[2] === SHA && workflows[wf[1]!] !== undefined) return send(200, { encoding: "base64", content: Buffer.from(workflows[wf[1]!]!).toString("base64") });
    if (u.startsWith("/users/")) return userStatus === 200 ? send(200, { type: userType }) : send(userStatus, {});
    send(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dir = mkdtempSync(join(tmpdir(), "gates-"));
  writeFileSync(join(dir, "event.json"), JSON.stringify({ pull_request: { number: 7 } }));
  writeFileSync(join(dir, "PROTECTED"), REQUIRED_PATTERNS.map((p) => `${p} @irfanbuild`).join("\n") + "\n");
});
afterAll(() => server.close());

function run(command: string, extra: Record<string, string> = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [cli, command], {
      env: { PATH: process.env.PATH, GITHUB_API_URL: url, GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "o/r", GITHUB_EVENT_PATH: join(dir, "event.json"), PROTECTED_FILE: join(dir, "PROTECTED"), ...extra },
    }, (err, stdout, stderr) => resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, out: stdout + stderr }));
  });
}

describe("cli protected", () => {
  it("passes when nothing protected changes", async () => {
    pr = { body: "", changed_files: 1, files: [{ filename: "README.md" }] };
    userStatus = 200; userType = "User";
    expect((await run("protected")).code).toBe(0);
  });
  it("fails a protected change without approval, passes with it", async () => {
    pr = { body: "no approval", changed_files: 1, files: [{ filename: ".github/workflows/gates.yml" }] };
    const bad = await run("protected");
    expect(bad.code).toBe(1);
    expect(bad.out).toContain("Approved-by: @irfanbuild");
    pr.body = "ok\nApproved-by: @irfanbuild";
    expect((await run("protected")).code).toBe(1); // no commit named
    pr.body = `ok\nApproved-by: @irfanbuild ${SHA.slice(0, 7)}`;
    expect((await run("protected")).code).toBe(1); // a prefix is not an approval
    pr.body = `ok\nApproved-by: @irfanbuild ${SHA.slice(0, 12)}`;
    expect((await run("protected")).code).toBe(1); // 12 chars is a prefix too: all 40 are required
    pr.body = `ok\nApproved-by: @irfanbuild ${SHA}`;
    expect((await run("protected")).code).toBe(0);
  });
  it("fails when the event head differs from the PR head (a newer push is pending)", async () => {
    pr = { body: "", changed_files: 1, files: [{ filename: "README.md" }] };
    writeFileSync(join(dir, "event2.json"), JSON.stringify({ pull_request: { number: 7, head: { sha: "f".repeat(40) } } }));
    expect((await run("protected", { GITHUB_EVENT_PATH: join(dir, "event2.json") })).code).toBe(1);
  });
  it("fails a PR whose head workflows ask for a write token", async () => {
    pr = { body: "", changed_files: 1, files: [{ filename: "README.md" }] };
    workflows = { "ok.yml": "on: push\npermissions:\n  contents: read\n", "bad.yml": "on: push\npermissions:\n  contents: write\n" };
    const r = await run("protected");
    expect(r.code).toBe(1);
    expect(r.out).toContain("bad.yml");
    // The reviewer's payload: a job-level write scope behind a YAML explicit key.
    workflows = { "ok.yml": "on: push\npermissions:\n  contents: read\n", "probe.yml": "on: pull_request\npermissions:\n  contents: read\njobs:\n  p:\n    runs-on: ubuntu-latest\n    ? permissions\n    :\n      contents: write\n    steps:\n      - run: true\n" };
    const r2 = await run("protected");
    expect(r2.code).toBe(1);
    expect(r2.out).toContain("probe.yml:9");
    workflows = { "ok.yml": "on: push\npermissions:\n  contents: read\n" };
  });
  it("fails workflows hiding a write scope behind NEL, LS or PS (reviewer's payloads)", async () => {
    pr = { body: "", changed_files: 1, files: [{ filename: "README.md" }] };
    for (const sep of ["\u0085", "\u2028", "\u2029"]) {
      const probe = ["on: pull_request", "permissions:", "  contents: read", "jobs:", "  probe:", `    runs-on: ubuntu-latest # x${sep}    permissions: write-all`, "    steps:", "      - run: true", ""].join("\n");
      workflows = { "ok.yml": "on: push\npermissions:\n  contents: read\n", "probe.yml": probe };
      const r = await run("protected");
      expect(r.code, `U+${sep.charCodeAt(0).toString(16)}`).toBe(1);
      expect(r.out).toContain("probe.yml:6");
      expect(r.out).toContain(`U+${sep.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
    }
    workflows = { "ok.yml": "on: push\npermissions:\n  contents: read\n" };
  });
  it("counts a rename out of a protected path", async () => {
    pr = { body: "", changed_files: 1, files: [{ filename: "docs/x", previous_filename: "ci/x" }] };
    expect((await run("protected")).code).toBe(1);
  });
  it("fails closed on an incomplete file list and on API errors", async () => {
    pr = { body: "", changed_files: 5, files: [{ filename: "README.md" }] };
    expect((await run("protected")).code).toBe(1);
    pr = { body: "", changed_files: 5000, files: [] };
    expect((await run("protected")).code).toBe(1);
    pr = { body: "", changed_files: 1, files: [{ filename: "README.md" }] };
    userStatus = 500;
    expect((await run("protected")).code).toBe(1);
  });
  it("fails when the owner is not a person", async () => {
    pr = { body: "", changed_files: 1, files: [{ filename: "README.md" }] };
    userStatus = 404;
    expect((await run("protected")).code).toBe(1);
    userStatus = 200; userType = "Bot";
    expect((await run("protected")).code).toBe(1);
  });
});

describe("cli workflow-permissions", () => {
  it("passes this repo's own workflows and fails a write scope", async () => {
    const repoWorkflows = join(import.meta.dirname, "../../../.github/workflows");
    expect((await run("workflow-permissions", { WORKFLOWS_DIR: repoWorkflows })).code).toBe(0);
    const d = mkdtempSync(join(tmpdir(), "wf-"));
    writeFileSync(join(d, "x.yml"), "on: push\npermissions: write-all\n");
    expect((await run("workflow-permissions", { WORKFLOWS_DIR: d })).code).toBe(1);
  });
  it("fails workflows with NEL, LS, PS, VT, FF or a lone CR (reviewer's payloads)", async () => {
    for (const sep of ["\u0085", "\u2028", "\u2029", "\u000b", "\u000c", "\r"]) {
      const d = mkdtempSync(join(tmpdir(), "wf-"));
      writeFileSync(join(d, "x.yml"), `on: pull_request\npermissions:\n  contents: read\njobs:\n  p:\n    runs-on: ubuntu-latest # x${sep}    permissions: write-all\n    steps:\n      - run: true\n`);
      const r = await run("workflow-permissions", { WORKFLOWS_DIR: d });
      expect(r.code, JSON.stringify(sep)).toBe(1);
      expect(r.out).toContain("x.yml:6");
    }
  });
});

describe("cli aggregate", () => {
  it("exits 1 on skipped or cancelled, 0 on all success", async () => {
    expect((await run("aggregate", { NEEDS_JSON: '{"a":{"result":"success"}}' })).code).toBe(0);
    expect((await run("aggregate", { NEEDS_JSON: '{"a":{"result":"success"},"b":{"result":"skipped"}}' })).code).toBe(1);
    expect((await run("aggregate", { NEEDS_JSON: '{"a":{"result":"cancelled"}}' })).code).toBe(1);
  });
});
