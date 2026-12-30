// Intent check. Pure logic: no network, no files. cli.ts wires it to GitHub.
//
// Gate rule 3, "no intent, no review": a PR carries a one-page intent, docs/intents/<ticket>.md,
// next to the code. The PR body names it on a line of its own:
//   Intent: docs/intents/<ticket>-<slug>.md      (or: Intent: <ticket>)
// and that exact file must be added or really changed in this PR and be complete. A small fix says
//   Intent: trivial <one line why>
// instead, and may not be bigger than TRIVIAL_MAX_FILES files or TRIVIAL_MAX_LINES changed lines.
// Directives are read from the PR body as rendered: HTML comments and code fences are ignored.
// The ticket is never guessed from the branch name.

import { patchChangesContent, stripComments, visibleBody, visibleReason, words } from "./body.ts";
import type { ChangedFile } from "./body.ts";

export const INTENT_DIR = "docs/intents/";
/** docs/intents/<ticket>.md or docs/intents/<ticket>-<slug>.md. TEMPLATE.md and README.md are not intents. */
export const INTENT_FILE_RE = /^docs\/intents\/(\d{3})(?:-[a-z0-9][a-z0-9-]*)?\.md$/;
export const MAX_INTENT_LINES = 120; // "one page"
export const TRIVIAL_MAX_FILES = 3;
export const TRIVIAL_MAX_LINES = 50;

export const REQUIRED_SECTIONS = ["Problem", "Outcome", "Scope", "Acceptance checks", "Protected areas touched", "How to verify"] as const;

/** Fewest real words each part of an intent must hold. "None" is one word, so it is enough where nothing applies. */
export const MIN_WORDS = {
  Problem: 8,
  Outcome: 8,
  In: 3,
  Out: 1,
  "Acceptance item": 3,
  "Protected areas touched": 1,
  "How to verify": 3,
} as const;

export function isIntentFile(path: string): boolean {
  return INTENT_FILE_RE.test(path);
}

export type IntentRef = { kind: "trivial"; reason: string } | { kind: "file"; path: string } | { kind: "ticket"; ticket: string } | { kind: "invalid"; value: string };

/** Every `Intent: ...` line in the visible PR body (bullet allowed), in order. */
export function intentRefs(body: string): IntentRef[] {
  const out: IntentRef[] = [];
  for (const raw of visibleBody(body).split(/\r?\n/)) {
    const m = /^\s*(?:[-*]\s+)?intent:\s*(.*?)\s*$/i.exec(raw);
    if (!m) continue;
    const value = m[1] as string;
    const t = /^trivial\b[\s:,-]*(.*)$/i.exec(value);
    if (t) out.push({ kind: "trivial", reason: (t[1] as string).trim() });
    else if (isIntentFile(value)) out.push({ kind: "file", path: value });
    else if (/^\d{3}$/.test(value)) out.push({ kind: "ticket", ticket: value });
    else out.push({ kind: "invalid", value });
  }
  return out;
}

const MIN_REASON = 8;
const PLACEHOLDER_RE = /^(?:[-*]\s*)?(?:tbd|todo|tba|n\/a|\.{3}|…|-|\?)?$/i;

export interface Sections {
  sections: Map<string, string>; // lower-case title -> body
  problems: string[];
}

export function parseSections(text: string): Sections {
  const sections = new Map<string, string>();
  const problems: string[] = [];
  const lines = stripComments(text).split(/\r?\n/);
  let current: string | null = null;
  let fence = false;
  let buf: string[] = [];
  const flush = () => {
    if (current !== null) sections.set(current, buf.join("\n").trim());
    buf = [];
  };
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = !fence ? /^##\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (h) {
      flush();
      current = (h[1] as string).toLowerCase();
      if (sections.has(current)) problems.push(`section "${h[1]}" appears twice`);
      continue;
    }
    buf.push(line);
  }
  flush();
  return { sections, problems };
}

/** Too few real words, or the same word over and over. */
function thin(text: string, min: number): boolean {
  const w = words(text);
  if (w.length < min) return true;
  return new Set(w.map((x) => x.toLowerCase())).size < Math.ceil(min / 2);
}

/** Problems with one intent file's text. Empty list means it is complete. */
export function checkIntentText(path: string, text: string): string[] {
  const problems: string[] = [];
  const add = (m: string) => problems.push(`${path}: ${m}`);
  const lineCount = text.replace(/\n+$/, "").split(/\r?\n/).length;
  if (lineCount > MAX_INTENT_LINES) add(`is ${lineCount} lines; an intent is one page (at most ${MAX_INTENT_LINES} lines)`);
  const { sections, problems: dup } = parseSections(text);
  for (const d of dup) add(d);
  const need = (what: string, value: string, min: number) => {
    if (thin(value, min)) add(`${what} is too thin: say it in at least ${min} real word${min === 1 ? "" : "s"}, not filler`);
  };
  for (const name of REQUIRED_SECTIONS) {
    const body = sections.get(name.toLowerCase());
    if (body === undefined) {
      add(`missing section "## ${name}"`);
      continue;
    }
    if (PLACEHOLDER_RE.test(body.trim())) {
      add(`section "## ${name}" is empty; fill it in (write "None" if nothing applies)`);
      continue;
    }
    if (name === "Problem" || name === "Outcome" || name === "How to verify" || name === "Protected areas touched") {
      need(`section "## ${name}"`, body, MIN_WORDS[name]);
    }
    if (name === "Scope") {
      for (const [side, where] of [["In", "inside"], ["Out", "outside"]] as const) {
        const m = new RegExp(`^\\s*(?:[-*]\\s+)?\\**${side}\\**\\s*:\\**[ \\t]*(\\S.*)$`, "im").exec(body);
        if (!m) add(`section "## Scope" needs a line "${side}: ..." (what is ${where} this change)`);
        else need(`"## Scope" line "${side}:"`, m[1] as string, MIN_WORDS[side]);
      }
    }
    if (name === "Acceptance checks") {
      const items = [...body.matchAll(/^\s*(?:[-*]|\d+[.)])\s+(\S.*)$/gm)].map((m) => m[1] as string);
      if (items.length === 0) add(`section "## Acceptance checks" needs at least one list item`);
      else if (!items.some((i) => !thin(i, MIN_WORDS["Acceptance item"]))) add(`section "## Acceptance checks" is too thin: no list item has at least ${MIN_WORDS["Acceptance item"]} real words`);
    }
  }
  return problems;
}

export interface IntentInput {
  changedFiles: ChangedFile[];
  prBody: string;
  /** Text of a file at the PR head, or null if it does not exist there. */
  readAtHead: (path: string) => Promise<string | null>;
}

export interface IntentResult {
  ok: boolean;
  problems: string[];
  trivial: string | null;
  intentFiles: string[];
}

const fail = (problems: string[], intentFiles: string[] = []): IntentResult => ({ ok: false, problems, trivial: null, intentFiles });

const HOW = `Add the line "Intent: docs/intents/<ticket>-<slug>.md" to the PR body (a file from docs/intents/TEMPLATE.md, added or changed in this PR), or "Intent: trivial <one line reason>" for a small fix`;

export async function evaluateIntent(input: IntentInput): Promise<IntentResult> {
  const refs = intentRefs(input.prBody);
  if (refs.length === 0) return fail([`no Intent line in the PR body (HTML comments do not count). ${HOW}.`]);
  if (new Set(refs.map((r) => JSON.stringify(r))).size > 1) return fail([`the PR body has ${refs.length} different Intent lines; keep exactly one. ${HOW}.`]);
  const ref = refs[0] as IntentRef;

  if (ref.kind === "invalid") return fail([`Intent line "Intent: ${ref.value}" does not name an intent file. ${HOW}.`]);

  if (ref.kind === "trivial") {
    const problems: string[] = [];
    if (!visibleReason(ref.reason) || ref.reason.length < MIN_REASON || /^<.*>$/.test(ref.reason)) {
      problems.push(`"Intent: trivial" needs a real one-line reason (at least ${MIN_REASON} characters), e.g. "Intent: trivial typo in README"`);
    }
    const files = new Set(input.changedFiles.map((f) => f.path)).size;
    const lines = input.changedFiles.reduce((n, f) => n + f.additions + f.deletions, 0);
    if (files > TRIVIAL_MAX_FILES || lines > TRIVIAL_MAX_LINES) {
      problems.push(`"Intent: trivial" is for small fixes (at most ${TRIVIAL_MAX_FILES} files and ${TRIVIAL_MAX_LINES} changed lines); this PR changes ${files} file(s) and ${lines} line(s). Write a real intent`);
    }
    return { ok: problems.length === 0, problems, trivial: ref.reason, intentFiles: [] };
  }

  const entries = new Map<string, ChangedFile>();
  for (const f of input.changedFiles) if (f.status !== "removed") entries.set(f.path, f);

  let path: string;
  if (ref.kind === "file") path = ref.path;
  else {
    const hits = [...entries.keys()].filter((p) => INTENT_FILE_RE.exec(p)?.[1] === ref.ticket).sort();
    if (hits.length !== 1) {
      return fail([hits.length === 0 ? `"Intent: ${ref.ticket}" but this PR adds or changes no docs/intents/${ref.ticket}*.md. ${HOW}.` : `"Intent: ${ref.ticket}" matches ${hits.join(", ")}; name the one file instead`]);
    }
    path = hits[0] as string;
  }

  const entry = entries.get(path);
  if (!entry) return fail([`Intent line names ${path}, but this PR does not add or change it (or deletes it). The intent for a change is written or updated in the same PR`], [path]);
  if (entry.status !== "added") {
    if (typeof entry.patch !== "string") return fail([`${path}: changed in the PR but its diff is not available, so a real change cannot be confirmed; failing closed`], [path]);
    if (!patchChangesContent(entry.patch)) return fail([`${path}: the PR only changes whitespace in it. Update the intent for this change, or write a new one`], [path]);
  }
  const text = await input.readAtHead(path);
  if (text === null) return fail([`${path}: changed in the PR but not readable at the head commit (deleted?)`], [path]);
  const problems = checkIntentText(path, text);
  return { ok: problems.length === 0, problems, trivial: null, intentFiles: [path] };
}
