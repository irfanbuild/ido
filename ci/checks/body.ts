// Shared helpers for the intent and docs checks: what a PR body really says, and what a PR changed.

/** One entry per path the PR touches. A rename also yields its old path with status "removed". */
export interface ChangedFile {
  path: string;
  /** GitHub file status: added, removed, modified, renamed, changed, copied. */
  status: string;
  additions: number;
  deletions: number;
  /** Unified diff from the API; absent for binary or very large files. */
  patch?: string | null;
}

/** Plain test helper shape: a bare path means "added". */
export function asChanged(f: string | ChangedFile): ChangedFile {
  return typeof f === "string" ? { path: f, status: "added", additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+x" } : f;
}

/**
 * Remove HTML comments. GitHub hides them when rendering, so a reviewer never sees what is inside.
 * An unterminated `<!--` hides the rest of the text, so it is cut there too.
 */
export function stripComments(text: string): string {
  return (text ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/<!--[\s\S]*$/, "");
}

/** The PR body as a reviewer sees it: no HTML comments and no fenced code. Directives are read from this only. */
export function visibleBody(body: string): string {
  const out: string[] = [];
  let fence = false;
  for (const line of stripComments(body).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (!fence) out.push(line);
  }
  return out.join("\n");
}

/** Does a diff change anything beyond whitespace? Added and removed lines are compared with whitespace removed. */
export function patchChangesContent(patch: string): boolean {
  const balance = new Map<string, number>();
  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    const sign = line[0];
    if (sign !== "+" && sign !== "-") continue;
    const key = line.slice(1).replace(/\s+/g, "");
    if (key === "") continue;
    balance.set(key, (balance.get(key) ?? 0) + (sign === "+" ? 1 : -1));
  }
  for (const n of balance.values()) if (n !== 0) return true;
  return false;
}

/** A word is a run with at least two letters or digits, so "x" and "-" do not count. */
export function words(text: string): string[] {
  return (text.match(/[^\s]+/g) ?? []).filter((w) => (w.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2);
}

/** A reason a reviewer can actually see: zero-width and soft-hyphen characters removed, at least two real words. */
export function visibleReason(reason: string): string | null {
  const clean = reason.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "").trim();
  return words(clean).length >= 2 ? clean : null;
}
