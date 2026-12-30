// Workflow token permissions check. Pure logic: no network, no files.
//
// A pull_request workflow gets the token permissions its own file asks for, so a PR
// can ask for `contents: write` and push to main with it (no branch protection on the
// Free plan). This check fails any workflow that asks for a write scope, or that has
// no top-level `permissions:` block (then the repo default applies).
//
// The guard is two steps, and the second is only as good as the first:
//  1. Before parsing, reject unusual characters: every control character and every
//     line or paragraph separator except tab, LF and CRLF (so U+0085, U+2028, U+2029,
//     U+000B, U+000C, a lone CR, any other C0/C1 control, and a BOM anywhere but the
//     very start). The `yaml` package (YAML 1.2) treats some of these as ordinary
//     characters and GitHub's parser treats them as line breaks, so text one of them
//     hides, such as a comment, can be a real `permissions:` key to GitHub.
//  2. Parse with a real YAML parser (`yaml`, exact version) and check the parsed tree:
//     every key named `permissions` (any case, any depth) must have a read-only value,
//     and the check fails closed on parse errors or warnings, duplicate keys, more than
//     one document, anchors, aliases, merge keys, explicit tags and non-scalar keys.
//
// This is a parser differential defence, not a proof that the parser's view equals
// GitHub's: the two can differ in ways nobody has found yet. Rejecting unusual
// characters is the guard against the differences found so far.

import { isMap, isPair, isScalar, LineCounter, parseAllDocuments, visit } from "yaml";

export interface PermissionProblem {
  file: string;
  line: number;
  message: string;
}

const ALLOWED_VALUE = new Set(["read", "none"]);

const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

/** Characters a workflow file may not contain. Allowed: printable text, tab, LF, CRLF, and a BOM at offset 0. */
export function unusualCharacters(text: string): { line: number; message: string }[] {
  const out: { line: number; message: string }[] = [];
  let line = 1;
  for (let i = 0; i < text.length; i++) {
    const cp = text.charCodeAt(i);
    if (cp === 0x0a) {
      line++;
      continue;
    }
    if (cp === 0x09) continue;
    if (cp === 0x0d) {
      if (text.charCodeAt(i + 1) === 0x0a) continue; // CRLF
      out.push({ line, message: `a lone CR (${hex(cp)}) is not allowed in workflows (GitHub and the YAML parser may disagree on where the line ends)` });
      continue;
    }
    if (cp === 0xfeff && i === 0) continue;
    const control = cp < 0x20 || (cp >= 0x7f && cp <= 0x9f);
    if (control || cp === 0x2028 || cp === 0x2029 || cp === 0xfeff) {
      out.push({ line, message: `character ${hex(cp)} is not allowed in workflows (control characters, line and paragraph separators, and a BOM after the start can hide text from this check)` });
    }
  }
  return out;
}

type Ranged = { range?: [number, number, number] | null } | null | undefined;

function keyString(key: unknown): string | null {
  if (!isScalar(key)) return null;
  const v = key.value;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null) return String(v);
  return null;
}

export function checkWorkflow(file: string, text: string): PermissionProblem[] {
  const problems: PermissionProblem[] = [];
  const lc = new LineCounter();
  const lineOf = (node: unknown): number => {
    const r = (node as Ranged)?.range;
    return r ? lc.linePos(r[0]).line : 0;
  };
  const add = (line: number, message: string) => problems.push({ file, line, message });

  // Fail closed before parsing: report every offending character (capped) and stop.
  const odd = unusualCharacters(text);
  if (odd.length > 0) {
    for (const o of odd.slice(0, 5)) add(o.line, o.message);
    if (odd.length > 5) add(0, `${odd.length - 5} more unusual character(s) not listed`);
    return problems;
  }

  let docs: ReturnType<typeof parseAllDocuments>;
  try {
    docs = parseAllDocuments(text, { lineCounter: lc, uniqueKeys: true, strict: true, merge: false });
  } catch (err) {
    add(0, `cannot parse YAML: ${(err as Error).message}`);
    return problems;
  }
  if (!Array.isArray(docs) || docs.length !== 1) {
    add(0, `a workflow must be exactly one YAML document, found ${Array.isArray(docs) ? docs.length : 0}`);
    return problems;
  }
  const doc = docs[0]!;
  for (const e of doc.errors) add(e.linePos?.[0]?.line ?? 0, `YAML error ${e.code}: ${e.message.split("\n")[0]}`);
  for (const e of doc.warnings) add(e.linePos?.[0]?.line ?? 0, `YAML warning ${e.code}: ${e.message.split("\n")[0]}`);
  if (problems.length) return problems;

  const checkValue = (value: unknown, where: number) => {
    if (isScalar(value)) {
      if (value.value === "read-all") return;
      add(lineOf(value) || where, `permissions: ${String(value.value)} is not allowed (use read-all, {} or per-scope read/none)`);
      return;
    }
    if (isMap(value)) {
      for (const p of value.items) {
        const scope = keyString(p.key);
        const v = p.value;
        const line = lineOf(p.key) || where;
        if (scope === null) {
          add(line, "a permission scope must be a plain key");
          continue;
        }
        if (!isScalar(v) || typeof v.value !== "string" || !ALLOWED_VALUE.has(v.value)) {
          const got = isScalar(v) ? String(v.value) : v ? "a nested value" : "nothing";
          add(line, `permission "${scope}" must be read or none, got "${got}"`);
        }
      }
      return;
    }
    add(where, "permissions must be read-all, {} or a map of scope: read|none");
  };

  visit(doc, {
    Alias(_k, node) {
      add(lineOf(node), "YAML aliases are not allowed in workflows");
    },
    Node(_k, node) {
      if (node.anchor) add(lineOf(node), "YAML anchors are not allowed in workflows");
      if (node.tag) add(lineOf(node), "YAML tags are not allowed in workflows");
    },
    Pair(_k, pair) {
      const line = lineOf(pair.key) || lineOf(pair.value);
      if (pair.key !== null && !isScalar(pair.key)) {
        add(line, "non-scalar (complex) keys are not allowed in workflows");
        return;
      }
      const k = keyString(pair.key);
      if (k === null) return;
      if (k === "<<") add(line, "YAML merge keys are not allowed in workflows");
      if (k.trim().toLowerCase() === "permissions") checkValue(pair.value, line);
    },
  });

  const root = doc.contents;
  if (!isMap(root)) {
    add(0, "a workflow must be a YAML mapping");
    return problems;
  }
  if (!root.items.some((p) => isPair(p) && keyString(p.key) === "permissions")) {
    add(0, "no top-level permissions block (the repo default token permissions would apply); add `permissions: contents: read`");
  }
  return problems;
}

export function checkWorkflows(files: { path: string; text: string }[]): PermissionProblem[] {
  return files.flatMap((f) => checkWorkflow(f.path, f.text));
}
