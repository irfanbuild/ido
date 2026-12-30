// CLI for the intent and docs gates. Zero dependencies: `node ci/checks/cli.ts <command>`.
//   intent   intent check for the pull request in GITHUB_EVENT_PATH
//   docs     docs gate for the pull request in GITHUB_EVENT_PATH (map read from ./DOCMAP, or DOCS_FILE)
// Run it from a pull_request_target workflow so the script and DOCMAP come from the base branch.
// It never checks out or runs PR code: the PR, its file list and the head's files are read through the API.
import { appendFileSync, readFileSync } from "node:fs";
import type { ChangedFile } from "./body.ts";
import { evaluateDocs } from "./docs.ts";
import { evaluateIntent } from "./intent.ts";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

function summary(markdown: string): void {
  const f = process.env.GITHUB_STEP_SUMMARY;
  if (f) appendFileSync(f, markdown + "\n");
}

async function api(path: string, token: string): Promise<{ status: number; json: any; next: string | null }> {
  const base = process.env.GITHUB_API_URL ?? "https://api.github.com";
  const res = await fetch(path.startsWith("http") ? path : `${base}${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "hexaship-checks" },
  });
  const link = res.headers.get("link") ?? "";
  const next = /<([^>]+)>;\s*rel="next"/.exec(link)?.[1] ?? null;
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // leave json null; callers check status
  }
  return { status: res.status, json, next };
}

async function changedFiles(repo: string, number: number, expected: number, token: string): Promise<ChangedFile[]> {
  if (expected > 3000) throw new Error(`PR changes ${expected} files; the API lists at most 3000, cannot check`);
  const files: ChangedFile[] = [];
  let count = 0;
  let url: string | null = `/repos/${repo}/pulls/${number}/files?per_page=100`;
  while (url) {
    const r = await api(url, token);
    if (r.status !== 200 || !Array.isArray(r.json)) throw new Error(`listing PR files failed (HTTP ${r.status})`);
    for (const f of r.json) {
      count++;
      files.push({ path: f.filename, status: String(f.status ?? "modified"), additions: Number(f.additions ?? 0), deletions: Number(f.deletions ?? 0), patch: typeof f.patch === "string" ? f.patch : null });
      // A rename out of a mapped area counts as a change there, and the old name is gone.
      if (f.previous_filename) files.push({ path: f.previous_filename, status: "removed", additions: 0, deletions: 0, patch: null });
    }
    url = r.next;
  }
  if (count !== expected) throw new Error(`listed ${count} files but the PR reports ${expected}; failing closed`);
  return files;
}

interface Pr {
  repo: string;
  number: number;
  token: string;
  body: string;
  headSha: string;
  files: ChangedFile[];
}

async function loadPr(): Promise<Pr> {
  const token = process.env.GITHUB_TOKEN ?? env("GH_TOKEN");
  const repo = env("GITHUB_REPOSITORY");
  const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8"));
  const number: number | undefined = event.pull_request?.number ?? event.number;
  if (!number) throw new Error("event has no pull request number");
  // Fresh PR, not the event payload: a re-run after a body edit must see the new body.
  const pr = await api(`/repos/${repo}/pulls/${number}`, token);
  if (pr.status !== 200) throw new Error(`reading PR failed (HTTP ${pr.status})`);
  const headSha = String(pr.json.head?.sha ?? "");
  const eventHead = event.pull_request?.head?.sha;
  if (eventHead && eventHead !== headSha) {
    throw new Error(`PR head moved from ${String(eventHead).slice(0, 12)} to ${headSha.slice(0, 12)} during the check; the run for the new head decides`);
  }
  const files = await changedFiles(repo, number, pr.json.changed_files, token);
  return { repo, number, token, body: pr.json.body ?? "", headSha, files };
}

/** File at the PR head through the API: text, or null when it does not exist (404). */
async function readAtHead(pr: Pr, path: string): Promise<string | null> {
  const r = await api(`/repos/${pr.repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${pr.headSha}`, pr.token);
  if (r.status === 404) return null;
  if (r.status !== 200 || Array.isArray(r.json) || r.json?.type !== "file") throw new Error(`reading ${path} at head failed (HTTP ${r.status})`);
  if (r.json.encoding !== "base64") throw new Error(`reading ${path} at head: unexpected encoding ${r.json.encoding}`);
  return Buffer.from(r.json.content, "base64").toString("utf8");
}

function report(name: string, pr: Pr, problems: string[], detail: string): number {
  if (problems.length === 0) {
    console.log(`${name}: ok (${detail})`);
    summary(`### ${name}: ok\n${detail}`);
    return 0;
  }
  for (const p of problems) console.error(`::error::${p}`);
  summary(`### ${name}: FAILED\n${problems.map((p) => `- ${p}`).join("\n")}`);
  return 1;
}

async function intentCommand(): Promise<number> {
  const pr = await loadPr();
  const r = await evaluateIntent({ changedFiles: pr.files, prBody: pr.body, readAtHead: (p) => readAtHead(pr, p) });
  console.log(`PR #${pr.number}: ${pr.files.length} changed path(s)`);
  const detail = r.trivial !== null ? `trivial: ${r.trivial}` : `intent: ${r.intentFiles.join(", ")}`;
  return report("intent-check", pr, r.problems, detail);
}

async function docsCommand(): Promise<number> {
  const pr = await loadPr();
  const r = await evaluateDocs({
    docsText: readFileSync(process.env.DOCS_FILE ?? "DOCMAP", "utf8"),
    changedFiles: pr.files,
    prBody: pr.body,
    headSha: pr.headSha,
    docExists: async (p) => (await readAtHead(pr, p)) !== null,
  });
  console.log(`PR #${pr.number}: ${pr.files.length} changed path(s), ${r.touched.length} docs rule(s) touched`);
  for (const t of r.touched) console.log(`  ${t.rule.pattern}: ${t.files.slice(0, 5).join(", ")} -> ${t.satisfiedBy.length ? "updated " + t.satisfiedBy.join(", ") : "docs not updated"}`);
  if (r.override) console.log(`  Docs-unchanged override for ${pr.headSha.slice(0, 12)}: ${r.override.reason}`);
  return report("docs-gate", pr, r.problems, `${r.touched.length} rule(s) touched${r.override ? ", override used" : ""}`);
}

const cmd = process.argv[2];
try {
  if (cmd === "intent") process.exitCode = await intentCommand();
  else if (cmd === "docs") process.exitCode = await docsCommand();
  else throw new Error("usage: cli.ts intent|docs");
} catch (err) {
  console.error(`::error::${(err as Error).message}`);
  process.exitCode = 1;
}
