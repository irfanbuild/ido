// Docs gate. Pure logic: no network, no files. cli.ts wires it to GitHub.
//
// DOCMAP format, one rule per line (same style as PROTECTED):
//   <glob>  <doc-path> [<doc-path> ...]   # optional note
// Blank lines and lines starting with # are ignored. `**` crosses directories, `*` and `?`
// do not. Docs are plain repo-relative file paths, never globs, separated by spaces; a path with
// spaces is written in double quotes ("docs/my doc.md"). The first rule that matches a file
// governs it, so list specific rules before a catch-all.
//
// A PR that changes a file under a rule's glob must also change one of that rule's docs.
// A PR's intent file does NOT count: the intent says why, the doc says how it works now, and docs
// must never go stale. Otherwise the check fails, unless the PR body says (outside any HTML comment)
//   Docs-unchanged: <head-sha> <reason>
// The sha ties the override to one commit: a later push needs a new line, as with Approved-by.
// A rule that points at a doc missing at the PR head is a failure, so the map cannot rot.

import { patchChangesContent, visibleBody, visibleReason } from "./body.ts";
import type { ChangedFile } from "./body.ts";
import { matches } from "./glob.ts";

export interface DocsRule {
  line: number;
  pattern: string;
  docs: string[];
}

export interface DocsError {
  line: number;
  message: string;
}

export interface ParsedDocs {
  rules: DocsRule[];
  errors: DocsError[];
}

function pathProblem(p: string): string | null {
  if (p.startsWith("/") || /(^|\/)\.\.(\/|$)/.test(p) || p.includes("\\")) return "must be a relative repo path";
  if (/[*?[\]{}]/.test(p)) return "must be a file path, not a glob";
  if (p.endsWith("/")) return "must be a file, not a directory";
  return null;
}

/** Split a rule line into words. Double quotes keep spaces in a word; an unquoted `#` after whitespace starts a note. */
export function tokenize(line: string): { tokens: string[]; error: string | null } {
  const tokens: string[] = [];
  let i = 0;
  while (i < line.length) {
    const c = line[i] as string;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "#") break;
    let tok = "";
    while (i < line.length && !/\s/.test(line[i] as string)) {
      if (line[i] === '"') {
        const end = line.indexOf('"', i + 1);
        if (end < 0) return { tokens, error: "unterminated double quote" };
        tok += line.slice(i + 1, end);
        i = end + 1;
      } else {
        tok += line[i];
        i++;
      }
    }
    tokens.push(tok);
  }
  return { tokens, error: null };
}

export function parseDocs(text: string): ParsedDocs {
  const rules: DocsRule[] = [];
  const errors: DocsError[] = [];
  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = idx + 1;
    const { tokens, error } = tokenize(raw);
    if (error) {
      errors.push({ line, message: error });
      return;
    }
    if (tokens.length === 0) return;
    const pattern = tokens[0] as string;
    const docs = tokens.slice(1);
    const bad = pathProblem(pattern.replace(/\*+|\?/g, "x"));
    if (bad) {
      errors.push({ line, message: `rule "${pattern}": pattern ${bad}` });
      return;
    }
    if (docs.length === 0) {
      errors.push({ line, message: `rule "${pattern}" names no doc` });
      return;
    }
    for (const d of docs) {
      const p = pathProblem(d);
      if (p) {
        errors.push({ line, message: `rule "${pattern}": doc "${d}" ${p}` });
        return;
      }
    }
    rules.push({ line, pattern, docs });
  });
  if (rules.length === 0 && errors.length === 0) errors.push({ line: 0, message: "DOCMAP has no rules" });
  return { rules, errors };
}

export interface Override {
  sha: string; // lower case, 7 to 40 hex chars
  reason: string;
}

const MIN_REASON = 8;

/** `Docs-unchanged: <sha> <reason>` on a line of its own (bullet allowed), in the visible body: not in a comment or code fence. */
export function overrideLines(body: string): Override[] {
  const out: Override[] = [];
  for (const raw of visibleBody(body ?? "").split(/\r?\n/)) {
    const m = /^\s*(?:[-*]\s+)?docs-unchanged:\s*([0-9a-f]{7,40})\s+(\S.*?)\s*$/i.exec(raw);
    const reason = m ? visibleReason(m[2] as string) : null;
    if (m && reason && reason.length >= MIN_REASON) out.push({ sha: (m[1] as string).toLowerCase(), reason });
  }
  return out;
}

/** The override that names the PR head commit, if any. A trustworthy head is a full 40-char sha. */
export function currentOverride(body: string, headSha: string): Override | null {
  const head = (headSha ?? "").toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(head)) return null;
  return overrideLines(body).find((o) => head.startsWith(o.sha)) ?? null;
}

export interface DocsInput {
  docsText: string;
  changedFiles: ChangedFile[];
  prBody: string;
  /** Full 40-char SHA of the PR head commit. The override must name it. */
  headSha: string;
  /** Does the file exist at the PR head? A rejection fails the check closed. */
  docExists: (path: string) => Promise<boolean>;
}

export interface DocsResult {
  ok: boolean;
  problems: string[];
  /** Rules whose area changed. */
  touched: { rule: DocsRule; files: string[]; satisfiedBy: string[] }[];
  override: Override | null;
}

export async function evaluateDocs(input: DocsInput): Promise<DocsResult> {
  const problems: string[] = [];
  const parsed = parseDocs(input.docsText);
  for (const e of parsed.errors) problems.push(e.line > 0 ? `DOCMAP line ${e.line}: ${e.message}` : `DOCMAP: ${e.message}`);

  // Every mapped doc must exist at the head, whether or not this PR touches its area.
  const allDocs = [...new Set(parsed.rules.flatMap((r) => r.docs))];
  const exists = new Map<string, boolean>();
  for (const d of allDocs) {
    try {
      exists.set(d, await input.docExists(d));
    } catch (err) {
      problems.push(`could not check that ${d} exists (${(err as Error).message}); failing closed`);
      exists.set(d, true); // already reported; do not add a second message
    }
  }
  for (const r of parsed.rules) {
    for (const d of r.docs) if (exists.get(d) === false) problems.push(`DOCMAP line ${r.line}: rule "${r.pattern}" points at ${d}, which does not exist at the PR head`);
  }

  // Every path the PR touches (a rename or deletion out of a mapped area counts). Only a doc that still exists can satisfy a rule.
  const touchedPaths = [...new Set(input.changedFiles.map((f) => f.path))];
  // A doc counts only if its content really changed: whitespace-only edits and pure renames do not.
  // No patch (binary or very large file) cannot be verified, so it does not count (fail closed; use the override).
  const changedDocs = new Set(
    input.changedFiles.filter((f) => f.status !== "removed" && typeof f.patch === "string" && patchChangesContent(f.patch)).map((f) => f.path),
  );
  const override = currentOverride(input.prBody, input.headSha);
  const staleOverride = !override && overrideLines(input.prBody).length > 0;

  // The first rule that matches a file governs it.
  const byRule = new Map<DocsRule, string[]>();
  for (const f of touchedPaths) {
    const rule = parsed.rules.find((r) => matches(r.pattern, f));
    if (rule) byRule.set(rule, [...(byRule.get(rule) ?? []), f]);
  }
  const touched: DocsResult["touched"] = [];
  for (const rule of parsed.rules) {
    const files = byRule.get(rule);
    if (!files) continue;
    const satisfiedBy = rule.docs.filter((d) => changedDocs.has(d));
    touched.push({ rule, files, satisfiedBy });
    if (satisfiedBy.length > 0 || override) continue;
    const sample = files.slice(0, 5).join(", ");
    const why = staleOverride ? " (the Docs-unchanged line names an older commit; new pushes need a new one)" : "";
    problems.push(
      `${sample} changed (rule "${rule.pattern}") but none of its docs changed (${rule.docs.join(", ")}). ` +
        `An intent file does not count. Update a doc, or add the line "Docs-unchanged: ${input.headSha.slice(0, 12)} <reason>" to the PR body, outside any HTML comment${why}`,
    );
  }
  return { ok: problems.length === 0, problems, touched, override };
}
