// CLI for the CI gates: `node packages/gates/src/cli.ts <command>` (after `pnpm install`; the
// permissions check needs the `yaml` package).
//   protected   protected-paths check for the pull request in GITHUB_EVENT_PATH
//   aggregate   fail unless every job in NEEDS_JSON succeeded
//   workflow-permissions  fail if a workflow in ./.github/workflows asks for a write token
// `protected` also runs the workflow-permissions check on the PR head's workflow files,
// read through the API (never checked out or run).
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { aggregate } from "./aggregate.ts";
import type { PermissionProblem } from "./permissions.ts";
import { evaluate } from "./protected.ts";

// Loaded on demand: it needs the `yaml` package, and `aggregate` must run without an install.
const loadPermissions = () => import("./permissions.ts");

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
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "hexaship-gates" },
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

async function changedFiles(repo: string, number: number, expected: number, token: string): Promise<string[]> {
  if (expected > 3000) throw new Error(`PR changes ${expected} files; the API lists at most 3000, cannot check protected paths`);
  const files = new Set<string>();
  let count = 0;
  let url: string | null = `/repos/${repo}/pulls/${number}/files?per_page=100`;
  while (url) {
    const r = await api(url, token);
    if (r.status !== 200 || !Array.isArray(r.json)) throw new Error(`listing PR files failed (HTTP ${r.status})`);
    for (const f of r.json) {
      count++;
      files.add(f.filename);
      if (f.previous_filename) files.add(f.previous_filename); // a rename out of a protected path counts
    }
    url = r.next;
  }
  if (count !== expected) throw new Error(`listed ${count} files but the PR reports ${expected}; failing closed`);
  return [...files];
}

const WORKFLOW_RE = /\.ya?ml$/;

async function headWorkflows(repo: string, sha: string, token: string): Promise<{ path: string; text: string }[]> {
  const dir = await api(`/repos/${repo}/contents/.github/workflows?ref=${sha}`, token);
  if (dir.status === 404) return [];
  if (dir.status !== 200 || !Array.isArray(dir.json)) throw new Error(`listing head workflows failed (HTTP ${dir.status})`);
  const out: { path: string; text: string }[] = [];
  for (const item of dir.json) {
    if (!WORKFLOW_RE.test(item.name)) continue;
    if (item.type !== "file") throw new Error(`${item.path} is a ${item.type}, not a file; failing closed`);
    const f = await api(`/repos/${repo}/contents/${encodeURI(item.path)}?ref=${sha}`, token);
    if (f.status !== 200 || f.json?.encoding !== "base64") throw new Error(`reading ${item.path} at head failed (HTTP ${f.status})`);
    out.push({ path: item.path, text: Buffer.from(f.json.content, "base64").toString("utf8") });
  }
  return out;
}

function reportPermissions(problems: PermissionProblem[]): string[] {
  return problems.map((p) => `${p.file}${p.line ? `:${p.line}` : ""}: ${p.message}`);
}

async function protectedCommand(): Promise<number> {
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

  const result = await evaluate({
    protectedText: readFileSync(process.env.PROTECTED_FILE ?? "PROTECTED", "utf8"),
    changedFiles: files,
    prBody: pr.json.body ?? "",
    headSha,
    ownerIsPerson: async (login) => {
      const r = await api(`/users/${login}`, token);
      if (r.status === 404) return false;
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      return r.json.type === "User";
    },
  });

  const { checkWorkflows } = await loadPermissions();
  const permProblems = reportPermissions(checkWorkflows(await headWorkflows(repo, headSha, token)));
  for (const p of permProblems) result.problems.push(`workflow token: ${p}`);
  if (permProblems.length) result.ok = false;

  console.log(`PR #${number}: ${files.length} changed path(s), ${result.touched.length} protected rule(s) touched`);
  for (const t of result.touched) console.log(`  touches ${t.rule.pattern} (owner @${t.rule.owner}): ${t.files.slice(0, 5).join(", ")}`);
  if (result.approvedBy.length) console.log(`  approval lines found for: ${result.approvedBy.map((a) => "@" + a).join(", ")}`);
  if (result.ok) {
    console.log("protected-paths: ok");
    summary(`### protected-paths: ok\n${result.touched.length} protected rule(s) touched, all approved.`);
    return 0;
  }
  for (const p of result.problems) console.error(`::error::${p}`);
  summary(`### protected-paths: FAILED\n${result.problems.map((p) => `- ${p}`).join("\n")}`);
  return 1;
}

function aggregateCommand(): number {
  const needs = JSON.parse(env("NEEDS_JSON"));
  const r = aggregate(needs);
  for (const l of r.lines) console.log(l);
  summary(`### gates\n\`\`\`\n${r.lines.join("\n")}\n\`\`\``);
  if (!r.ok) console.error("::error::a gate did not succeed (failed, skipped or cancelled counts as failure)");
  return r.ok ? 0 : 1;
}

async function workflowPermissionsCommand(): Promise<number> {
  const { checkWorkflows } = await loadPermissions();
  const dir = process.env.WORKFLOWS_DIR ?? ".github/workflows";
  const files = readdirSync(dir).filter((n) => WORKFLOW_RE.test(n)).map((n) => ({ path: join(dir, n), text: readFileSync(join(dir, n), "utf8") }));
  const problems = reportPermissions(checkWorkflows(files));
  for (const p of problems) console.error(`::error::${p}`);
  if (problems.length === 0) console.log(`workflow-permissions: ok (${files.length} workflow file(s), no write scopes)`);
  return problems.length === 0 ? 0 : 1;
}

const cmd = process.argv[2];
try {
  if (cmd === "protected") process.exitCode = await protectedCommand();
  else if (cmd === "aggregate") process.exitCode = aggregateCommand();
  else if (cmd === "workflow-permissions") process.exitCode = await workflowPermissionsCommand();
  else throw new Error(`usage: cli.ts protected|aggregate|workflow-permissions`);
} catch (err) {
  console.error(`::error::${(err as Error).message}`);
  process.exitCode = 1;
}
