// Protected-paths check. Pure logic: no network, no files. cli.ts wires it to GitHub.
//
// PROTECTED file format, one rule per line:
//   <glob>  @<github-login>   # optional note
// Blank lines and lines starting with # are ignored. `**` crosses directories,
// `*` and `?` do not. A rule without an owner, or whose owner is not a real human
// account, is an error and fails the check ("owner rules pointing at nobody fail").

export interface Rule {
  line: number;
  pattern: string;
  owner: string; // login without the @, original case
}

export interface RuleError {
  line: number;
  message: string;
}

export interface ParsedProtected {
  rules: Rule[];
  errors: RuleError[];
}

// Rules the list must always carry, so removing the pipeline from the list is itself an error.
export const REQUIRED_PATTERNS = ["PROTECTED", ".github/workflows/**", "ci/**", "packages/gates/**"];

const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
// Not people: placeholders, and accounts that automation runs as.
const NOBODY = new Set([
  "nobody", "none", "no-one", "noone", "unowned", "unassigned", "tbd", "todo", "owner", "team", "everyone", "anyone", "all",
  "ghost", "github-actions", "dependabot", "claude", "codex", "paperclip", "hexaship", "bot",
]);

export function parseProtected(text: string): ParsedProtected {
  const rules: Rule[] = [];
  const errors: RuleError[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const line = idx + 1;
    const stripped = raw.replace(/\s+#.*$/, "").trim();
    if (stripped === "" || stripped.startsWith("#")) return;
    const parts = stripped.split(/\s+/);
    const pattern = parts[0] as string;
    if (parts.length === 1) {
      errors.push({ line, message: `rule "${pattern}" has no owner` });
      return;
    }
    if (parts.length > 2) {
      errors.push({ line, message: `rule "${pattern}" has more than one owner field; one named human per rule` });
      return;
    }
    const ownerField = parts[1] as string;
    if (!ownerField.startsWith("@")) {
      errors.push({ line, message: `rule "${pattern}": owner "${ownerField}" must be written @login` });
      return;
    }
    const owner = ownerField.slice(1);
    const bad = ownerProblem(owner);
    if (bad) {
      errors.push({ line, message: `rule "${pattern}": owner @${owner} ${bad}` });
      return;
    }
    if (pattern.startsWith("/") || pattern.includes("..") || pattern.includes("\\")) {
      errors.push({ line, message: `rule "${pattern}": pattern must be a relative repo path glob` });
      return;
    }
    rules.push({ line, pattern, owner });
  });
  if (rules.length === 0 && errors.length === 0) errors.push({ line: 0, message: "PROTECTED has no rules" });
  for (const req of REQUIRED_PATTERNS) {
    if (!rules.some((r) => r.pattern === req)) errors.push({ line: 0, message: `PROTECTED must contain a rule for ${req}` });
  }
  return { rules, errors };
}

/** Reason the login cannot be a named human, or null if the format is fine. */
export function ownerProblem(login: string): string | null {
  if (login === "") return "is empty";
  if (!LOGIN_RE.test(login)) return "is not a valid GitHub login";
  if (NOBODY.has(login.toLowerCase())) return "is a placeholder or an automation account, not a named human";
  return null;
}

export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const slashAfter = glob[i + 2] === "/";
        const atStart = i === 0 || glob[i - 1] === "/";
        if (atStart && slashAfter) {
          re += "(?:.*/)?"; // `**/` matches zero or more directories
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  // Globs come from PROTECTED, which the check reads from the trusted base branch, not from the PR.
  // Semgrep's detect-non-literal-regexp skips this file by exact path in .github/workflows/gates.yml (nosemgrep comments are ignored there).
  return new RegExp(`^${re}$`);
}

export function matches(pattern: string, path: string): boolean {
  return globToRegExp(pattern).test(path);
}

export interface Touch {
  rule: Rule;
  files: string[];
}

/** Which rules a set of changed paths touches. Case-sensitive, as git is. */
export function touchedRules(rules: Rule[], changed: string[]): Touch[] {
  const out: Touch[] = [];
  for (const rule of rules) {
    const re = globToRegExp(rule.pattern);
    const files = changed.filter((f) => re.test(f));
    if (files.length > 0) out.push({ rule, files });
  }
  return out;
}

export interface ApprovalLine {
  login: string; // lower case
  sha: string; // lower case, exactly 40 hex chars
}

/**
 * `Approved-by: @login <sha>` on a line of its own (bullet and trailing spaces allowed).
 * The sha is the full 40-character PR head commit the owner approved (a prefix can be
 * brute-forced: 12 characters is about 2^48 tries to make a commit that matches). A line
 * without a full sha is not an approval: a later push must never inherit an earlier pass.
 */
export function approvalLines(body: string): ApprovalLine[] {
  const found: ApprovalLine[] = [];
  for (const raw of (body ?? "").split(/\r?\n/)) {
    const m = /^\s*(?:[-*]\s+)?approved-by:\s*@([A-Za-z0-9-]+)\s+([0-9a-f]{40})\s*$/i.exec(raw);
    if (m) found.push({ login: (m[1] as string).toLowerCase(), sha: (m[2] as string).toLowerCase() });
  }
  return found;
}

/** Owners whose approval line names the given head commit. */
export function approvalLogins(body: string, headSha: string): Set<string> {
  const head = (headSha ?? "").toLowerCase();
  const ok = new Set<string>();
  if (!/^[0-9a-f]{40}$/.test(head)) return ok; // no trustworthy head: nothing is approved
  for (const a of approvalLines(body)) if (head === a.sha) ok.add(a.login);
  return ok;
}

export interface Evaluation {
  ok: boolean;
  problems: string[];
  touched: Touch[];
  approvedBy: string[];
}

export interface EvaluateInput {
  protectedText: string;
  changedFiles: string[];
  prBody: string;
  /** Full 40-char SHA of the PR head commit. Approvals must name it. */
  headSha: string;
  /** Resolve owners against GitHub. Undefined means "this login is not a person". */
  ownerIsPerson: (login: string) => Promise<boolean>;
}

export async function evaluate(input: EvaluateInput): Promise<Evaluation> {
  const problems: string[] = [];
  const parsed = parseProtected(input.protectedText);
  for (const e of parsed.errors) problems.push(e.line > 0 ? `PROTECTED line ${e.line}: ${e.message}` : `PROTECTED: ${e.message}`);

  // Every owner must be a real human account, whether or not this PR touches their paths.
  const owners = [...new Set(parsed.rules.map((r) => r.owner.toLowerCase()))];
  const real = new Map<string, boolean>();
  for (const o of owners) {
    let ok = false;
    try {
      ok = await input.ownerIsPerson(o);
    } catch (err) {
      problems.push(`could not verify owner @${o} on GitHub (${(err as Error).message}); failing closed`);
      continue;
    }
    real.set(o, ok);
    if (!ok) problems.push(`PROTECTED: owner @${o} is not an existing human GitHub account`);
  }

  const touched = touchedRules(parsed.rules, input.changedFiles);
  const approved = approvalLogins(input.prBody, input.headSha);
  const stale = new Set(approvalLines(input.prBody).map((a) => a.login).filter((l) => !approved.has(l)));
  const needed = new Map<string, string[]>();
  for (const t of touched) {
    const o = t.rule.owner.toLowerCase();
    needed.set(o, [...(needed.get(o) ?? []), ...t.files]);
  }
  for (const [owner, files] of needed) {
    if (!approved.has(owner)) {
      const sample = [...new Set(files)].slice(0, 5).join(", ");
      const why = stale.has(owner) ? " (the approval line names an older commit; new pushes need a new approval)" : "";
      problems.push(`protected path changed (${sample}) but the PR body has no line "Approved-by: @${owner} ${input.headSha}"${why}`);
    }
  }
  return { ok: problems.length === 0, problems, touched, approvedBy: [...approved] };
}
