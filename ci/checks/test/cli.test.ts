// Runs cli.ts as a child process against a fake GitHub API on localhost.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

const cli = join(import.meta.dirname, "..", "cli.ts");
const HEAD = "0123456789abcdef0123456789abcdef01234567";
const intent = readFileSync(join(import.meta.dirname, "..", "..", "..", "ci/checks/test/fixtures/sample-intent.md"), "utf8");

interface Changed {
  filename: string;
  status?: string;
  additions?: number;
  deletions?: number;
  patch?: string;
  previous_filename?: string;
}
interface Fake {
  body?: string;
  files: Record<string, string | null>; // path at head -> text
  changed: (string | Changed)[];
}

async function run(command: string, fake: Fake, docs = "ci/checks/** README.md\n"): Promise<{ code: number | null; out: string }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const send = (status: number, json: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(json));
    };
    if (url.pathname === "/repos/o/r/pulls/7") return send(200, { body: fake.body ?? "", changed_files: fake.changed.length, head: { sha: HEAD, ref: "whatever" } });
    if (url.pathname === "/repos/o/r/pulls/7/files") return send(200, fake.changed.map((f) => (typeof f === "string" ? { filename: f, status: "added", additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+x" } : { status: "modified", additions: 1, deletions: 1, ...f })));
    const m = /^\/repos\/o\/r\/contents\/(.+)$/.exec(url.pathname);
    if (m) {
      const text = fake.files[decodeURIComponent(m[1] as string)];
      if (text === undefined || text === null) return send(404, { message: "Not Found" });
      return send(200, { type: "file", encoding: "base64", content: Buffer.from(text).toString("base64") });
    }
    send(500, { message: "unexpected " + req.url });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const dir = mkdtempSync(join(tmpdir(), "checks-cli-"));
  writeFileSync(join(dir, "event.json"), JSON.stringify({ pull_request: { number: 7, head: { sha: HEAD } } }));
  writeFileSync(join(dir, "DOCMAP"), docs);
  try {
    return await new Promise((resolve) => {
      const child = spawn(process.execPath, [cli, command], {
        env: { PATH: process.env.PATH ?? "", GITHUB_API_URL: `http://127.0.0.1:${port}`, GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "o/r", GITHUB_EVENT_PATH: join(dir, "event.json"), DOCS_FILE: join(dir, "DOCMAP") },
      });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("close", (code) => resolve({ code, out }));
    });
  } finally {
    server.close();
  }
}

const INTENT_LINE = "Intent: docs/intents/000-gates.md";
const template = readFileSync(join(import.meta.dirname, "..", "..", "..", ".github/pull_request_template.md"), "utf8");

describe("cli intent", () => {
  it("passes a PR whose Intent line names its intent", async () => {
    const r = await run("intent", { body: INTENT_LINE, changed: ["a.ts", "docs/intents/000-gates.md"], files: { "docs/intents/000-gates.md": intent } });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /intent-check: ok/);
  });
  it("fails a PR without one", async () => {
    const r = await run("intent", { changed: ["a.ts"], files: {} });
    assert.equal(r.code, 1);
    assert.match(r.out, /::error::no Intent line/);
  });
  it("fails the PR template as shipped", async () => {
    const r = await run("intent", { body: template, changed: ["a.ts"], files: {} });
    assert.equal(r.code, 1);
    assert.match(r.out, /does not name an intent file/);
  });
  it("fails a whitespace edit to an old intent named by the Intent line", async () => {
    const ws = { filename: "docs/intents/001-docker-environment.md", patch: "@@ -1 +1 @@\n-a  b\n+a b" };
    const r = await run("intent", { body: "Intent: docs/intents/001-docker-environment.md", changed: ["a.ts", ws], files: { "docs/intents/001-docker-environment.md": intent } });
    assert.equal(r.code, 1);
    assert.match(r.out, /only changes whitespace/);
  });
  it("passes a small trivial PR, fails a large one", async () => {
    const ok = await run("intent", { body: "Intent: trivial rename a variable", changed: ["a.ts"], files: {} });
    assert.equal(ok.code, 0, ok.out);
    const big = await run("intent", { body: "Intent: trivial rename a variable", changed: ["a.ts", "b.ts", "c.ts", "d.ts"], files: {} });
    assert.equal(big.code, 1);
    assert.match(big.out, /Write a real intent/);
  });
});

describe("cli docs", () => {
  it("fails when the area changed and the doc did not", async () => {
    const r = await run("docs", { changed: ["ci/checks/x.ts"], files: { "README.md": "x" } });
    assert.equal(r.code, 1);
    assert.match(r.out, /none of its docs changed/);
  });
  it("does not accept an intent file as the doc", async () => {
    const r = await run("docs", { changed: ["ci/checks/x.ts", "docs/intents/000-gates.md"], files: { "README.md": "x" } });
    assert.equal(r.code, 1);
  });
  it("fails on an override hidden in a comment, passes on a visible one", async () => {
    const line = `Docs-unchanged: ${HEAD} generated file, no doc covers it`;
    const hidden = await run("docs", { body: `<!--\n${line}\n-->`, changed: ["ci/checks/x.ts"], files: { "README.md": "x" } });
    assert.equal(hidden.code, 1);
    const visible = await run("docs", { body: line, changed: ["ci/checks/x.ts"], files: { "README.md": "x" } });
    assert.equal(visible.code, 0, visible.out);
  });
  it("counts a rename out of a mapped area", async () => {
    const r = await run("docs", { changed: [{ filename: "moved/x.ts", status: "renamed", previous_filename: "ci/checks/x.ts" }], files: { "README.md": "x" } });
    assert.equal(r.code, 1);
  });
  it("passes when the doc changed", async () => {
    const r = await run("docs", { changed: ["ci/checks/x.ts", "README.md"], files: { "README.md": "x" } });
    assert.equal(r.code, 0, r.out);
  });
  it("fails when the mapped doc is missing at the head", async () => {
    const r = await run("docs", { changed: ["a.ts"], files: {} });
    assert.equal(r.code, 1);
    assert.match(r.out, /does not exist at the PR head/);
  });
  it("fails closed when the API errors", async () => {
    const r = await run("docs", { changed: ["a.ts"], files: {} }, "a.ts a/b/%00.md\n");
    assert.equal(r.code, 1);
  });
});
