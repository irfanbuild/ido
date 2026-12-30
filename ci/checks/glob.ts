// Glob matching for the DOCMAP map. Same rules as the PROTECTED checker (packages/gates/src/protected.ts
// on PR #2): `**` crosses directories, `*` and `?` do not, `**/` matches zero or more directories.
// Duplicated on purpose: these checks run on plain Node with no install, and packages/gates is not
// on main yet. Fold the two together once PR #2 has merged.

export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const slashAfter = glob[i + 2] === "/";
        const atStart = i === 0 || glob[i - 1] === "/";
        if (atStart && slashAfter) {
          re += "(?:.*/)?";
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
  // Globs come from DOCMAP, which the check reads from the trusted base branch, not from the PR.
  // Semgrep's detect-non-literal-regexp skips this file by exact path in .github/workflows/gates.yml (nosemgrep comments are ignored there).
  return new RegExp(`^${re}$`);
}

export function matches(pattern: string, path: string): boolean {
  return globToRegExp(pattern).test(path);
}
