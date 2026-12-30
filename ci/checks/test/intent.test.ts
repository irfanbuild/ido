import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { asChanged, patchChangesContent, stripComments, visibleBody } from "../body.ts";
import type { ChangedFile } from "../body.ts";
import { checkIntentText, evaluateIntent, intentRefs, isIntentFile, parseSections, REQUIRED_SECTIONS } from "../intent.ts";

const root = join(import.meta.dirname, "..", "..", "..");

const good = `# 009 Something

## Problem
Users wait far too long for the login page to load.

## Outcome
The login page loads in under a second for every user.

## Scope
- In: the login page
- Out: the signup page

## Acceptance checks
- page loads in under a second

## Protected areas touched
None

## How to verify
Run the tests.
`;

/** Replace one section's body. */
function withSection(text: string, name: string, body: string): string {
  const header = `## ${name}\n`;
  const at = text.indexOf(header);
  if (at === -1) return text;
  const bodyStart = at + header.length;
  const next = text.indexOf("\n## ", bodyStart);
  return `${text.slice(0, bodyStart)}${body}\n${next === -1 ? "" : text.slice(next)}`;
}

const OUTCOME = "## Outcome\nThe login page loads in under a second for every user.";
const TEMPLATE_SHIPPED = readFileSync(join(root, ".github/pull_request_template.md"), "utf8");

describe("isIntentFile", () => {
  it("tells intents from the template and other docs", () => {
    assert.ok(isIntentFile("docs/intents/004.md"));
    assert.ok(isIntentFile("docs/intents/004-intent-docs-gate.md"));
    assert.ok(!isIntentFile("docs/intents/TEMPLATE.md"));
    assert.ok(!isIntentFile("docs/intents/README.md"));
    assert.ok(!isIntentFile("docs/intents/sub/004.md"));
    assert.ok(!isIntentFile("docs/tickets/004-intent-and-docs-gate.md"));
  });
});

describe("body helpers", () => {
  it("strips comments, including an unterminated one", () => {
    assert.equal(stripComments("a<!-- x -->b"), "ab");
    assert.equal(stripComments("a<!--\nx\n-->b<!--y-->c"), "abc");
    assert.equal(stripComments("a<!-- never closed\nIntent: trivial hidden here"), "a");
  });
  it("hides code fences from the visible body", () => {
    assert.equal(visibleBody("a\n```\nIntent: trivial x\n```\nb").trim(), "a\nb");
  });
  it("tells a whitespace-only diff from a real one", () => {
    assert.ok(!patchChangesContent("@@ -1,2 +1,2 @@\n-hello  world\n+hello world\n context"));
    assert.ok(!patchChangesContent("@@ -1 +1,2 @@\n+\n line"));
    assert.ok(patchChangesContent("@@ -1 +1 @@\n-hello\n+hello there"));
    assert.ok(patchChangesContent("@@ -0,0 +1 @@\n+new"));
  });
});

describe("intentRefs", () => {
  it("reads the Intent line", () => {
    assert.deepEqual(intentRefs("x\nIntent: docs/intents/009-thing.md\ny"), [{ kind: "file", path: "docs/intents/009-thing.md" }]);
    assert.deepEqual(intentRefs("- intent: 009"), [{ kind: "ticket", ticket: "009" }]);
    assert.deepEqual(intentRefs("x\nIntent: trivial typo in README\ny"), [{ kind: "trivial", reason: "typo in README" }]);
    assert.deepEqual(intentRefs("- intent: TRIVIAL: fix a typo"), [{ kind: "trivial", reason: "fix a typo" }]);
    assert.deepEqual(intentRefs("Intent: trivial"), [{ kind: "trivial", reason: "" }]);
    assert.deepEqual(intentRefs("Intent: docs/intents/<ticket>-<slug>.md"), [{ kind: "invalid", value: "docs/intents/<ticket>-<slug>.md" }]);
    assert.deepEqual(intentRefs("this is Intent: trivial but mid-line"), []);
    assert.deepEqual(intentRefs(""), []);
  });
  it("ignores HTML comments and code fences", () => {
    assert.deepEqual(intentRefs("<!--\nIntent: trivial hidden reason here\n-->"), []);
    assert.deepEqual(intentRefs("<!-- Every PR carries its intent.\nIntent: trivial <one line why> -->"), []);
    assert.deepEqual(intentRefs("```\nIntent: trivial in a code block\n```"), []);
  });
});

describe("checkIntentText", () => {
  it("accepts a complete intent", () => {
    assert.deepEqual(checkIntentText("i.md", good), []);
  });

  it("names each missing section", () => {
    for (const name of REQUIRED_SECTIONS) {
      const text = good.replace(new RegExp(`## ${name}\\n[\\s\\S]*?(?=\\n## |$)`), "");
      const p = checkIntentText("i.md", text);
      assert.equal(p.length, 1, name);
      assert.match(p[0] as string, new RegExp(`missing section "## ${name}"`));
    }
  });

  it("fails empty and placeholder sections", () => {
    for (const body of ["", "TBD", "todo", "...", "-", "<!-- only a comment -->"]) {
      const p = checkIntentText("i.md", withSection(good, "Outcome", body));
      assert.equal(p.length, 1, JSON.stringify(body));
      assert.match(p[0] as string, /section "## Outcome" is empty/);
    }
  });

  it("needs both In and Out under Scope", () => {
    assert.match(checkIntentText("i.md", withSection(good, "Scope", "- In: the login page"))[0] as string, /needs a line "Out:/);
    assert.match(checkIntentText("i.md", withSection(good, "Scope", "- Out: signup"))[0] as string, /needs a line "In:/);
    assert.match(checkIntentText("i.md", withSection(good, "Scope", "- In:\n- Out:")).join("\n"), /needs a line "In:/);
    assert.deepEqual(checkIntentText("i.md", withSection(good, "Scope", "In: the login page\nOut: signup")), []);
    assert.deepEqual(checkIntentText("i.md", withSection(good, "Scope", "- **In:** the login page\n- **Out:** signup")), []);
  });

  it("needs a list item under Acceptance checks", () => {
    assert.match(checkIntentText("i.md", withSection(good, "Acceptance checks", "it works"))[0] as string, /at least one list item/);
    assert.deepEqual(checkIntentText("i.md", withSection(good, "Acceptance checks", "1. the page loads fast")), []);
  });

  it("rejects one-character and filler text in every section", () => {
    const sec = (name: string, body: string) => checkIntentText("i.md", withSection(good, name, body)).join("\n");
    assert.match(sec("Problem", "x"), /"## Problem" is too thin/);
    assert.match(sec("Outcome", "x x x x x x x x x"), /"## Outcome" is too thin/);
    assert.match(sec("Outcome", "It works now yes."), /"## Outcome" is too thin/);
    assert.match(sec("How to verify", "x"), /"## How to verify" is too thin/);
    assert.match(sec("Protected areas touched", "x"), /"## Protected areas touched" is too thin/);
    assert.match(sec("Scope", "- In: x\n- Out: x"), /"## Scope" line "In:" is too thin/);
    assert.match(sec("Scope", "- In: the login page\n- Out: x"), /"## Scope" line "Out:" is too thin/);
    assert.match(sec("Acceptance checks", "- x"), /Acceptance checks" is too thin/);
    assert.deepEqual(checkIntentText("i.md", withSection(good, "Scope", "- In: the login page\n- Out: None")), []);
  });

  it("is one page", () => {
    const p = checkIntentText("i.md", good + "more\n".repeat(130));
    assert.match(p.join("\n"), /one page/);
  });

  it("does not let a section hide in a comment or code fence", () => {
    const hidden = good.replace("## Outcome\nThe login page loads in under a second for every user.", "<!--\n## Outcome\nThe login page loads in under a second for every user.\n-->");
    assert.match(checkIntentText("i.md", hidden).join("\n"), /missing section "## Outcome"/);
    const fenced = good.replace("## Outcome\nThe login page loads in under a second for every user.", "```\n## Outcome\nThe login page loads in under a second for every user.\n```");
    assert.match(checkIntentText("i.md", fenced).join("\n"), /missing section "## Outcome"/);
  });

  it("matches section titles case-insensitively and flags duplicates", () => {
    assert.deepEqual(checkIntentText("i.md", good.replace("## How to verify", "## how to VERIFY")), []);
    assert.match(checkIntentText("i.md", good + "\n## Problem\nagain\n").join("\n"), /appears twice/);
    assert.equal(parseSections(good).sections.get("outcome"), "The login page loads in under a second for every user.");
  });

  it("fails the template as shipped", () => {
    const template = readFileSync(join(root, "docs/intents/TEMPLATE.md"), "utf8");
    const p = checkIntentText("TEMPLATE.md", template);
    for (const name of REQUIRED_SECTIONS) assert.match(p.join("\n"), new RegExp(`## ${name}`), name);
  });
});

describe("evaluateIntent", () => {
  const files: Record<string, string> = { "docs/intents/009-thing.md": good };
  const readAtHead = async (p: string) => files[p] ?? null;
  const INTENT_LINE = "Intent: docs/intents/009-thing.md";
  const mod = (path: string, patch: string | null = "@@ -1 +1 @@\n-old text\n+new text"): ChangedFile => ({ path, status: "modified", additions: 1, deletions: 1, patch });
  const base = { changedFiles: ["src/a.ts", "docs/intents/009-thing.md"].map(asChanged), prBody: INTENT_LINE, readAtHead };
  const big = (n: number): ChangedFile[] => Array.from({ length: n }, (_, i) => ({ path: `src/f${i}.ts`, status: "modified", additions: 1, deletions: 0, patch: "@@" }));

  it("rejects an Intent: trivial reason made of zero-width characters", async () => {
    const r = await evaluateIntent({ ...base, changedFiles: ["src/a.ts"].map(asChanged), prBody: "Intent: trivial " + "\u200B".repeat(8) });
    assert.equal(r.ok, false);
    const ok = await evaluateIntent({ ...base, changedFiles: ["src/a.ts"].map(asChanged), prBody: "Intent: trivial typo in README" });
    assert.ok(ok.ok);
  });

  it("passes a PR whose Intent line names a complete intent added in the PR", async () => {
    const r = await evaluateIntent(base);
    assert.deepEqual(r.problems, []);
    assert.ok(r.ok);
    assert.deepEqual(r.intentFiles, ["docs/intents/009-thing.md"]);
  });

  it("accepts the ticket number form when one intent file for it is in the PR", async () => {
    assert.ok((await evaluateIntent({ ...base, prBody: "Intent: 009" })).ok);
    const none = await evaluateIntent({ ...base, prBody: "Intent: 008" });
    assert.ok(!none.ok);
    assert.match(none.problems[0] as string, /adds or changes no docs\/intents\/008/);
  });

  it("accepts a real edit to an existing intent", async () => {
    const r = await evaluateIntent({ ...base, changedFiles: [asChanged("src/a.ts"), mod("docs/intents/009-thing.md")] });
    assert.deepEqual(r.problems, []);
  });

  it("fails a PR with no Intent line, whatever the branch or files", async () => {
    const r = await evaluateIntent({ ...base, prBody: "" });
    assert.ok(!r.ok);
    assert.match(r.problems[0] as string, /no Intent line/);
    assert.match(r.problems[0] as string, /Intent: trivial/);
    assert.ok(!(await evaluateIntent({ ...base, prBody: "just some words" })).ok);
  });

  it("fails the PR template exactly as shipped", async () => {
    const r = await evaluateIntent({ ...base, changedFiles: [asChanged("README.md")], prBody: TEMPLATE_SHIPPED });
    assert.ok(!r.ok);
    assert.match(r.problems[0] as string, /does not name an intent file/);
  });

  it("fails the old template, where the trivial example sat inside a comment", async () => {
    const old = "## Intent\n\nIntent: docs/intents/<ticket>-<slug>.md\n\n<!-- Every PR carries its intent. Small fix with nothing to say? Replace the line above with:\nIntent: trivial <one line why> -->\n";
    const r = await evaluateIntent({ ...base, changedFiles: [asChanged("README.md")], prBody: old });
    assert.ok(!r.ok);
    // and with the placeholder line removed there is no visible directive at all
    const hiddenOnly = await evaluateIntent({ ...base, changedFiles: [asChanged("README.md")], prBody: "<!--\nIntent: trivial <one line why> -->" });
    assert.ok(!hiddenOnly.ok);
    assert.match(hiddenOnly.problems[0] as string, /no Intent line/);
  });

  it("does not read an Intent line hidden in a comment or code fence", async () => {
    for (const body of [`<!--\n${INTENT_LINE}\n-->`, "```\nIntent: trivial a hidden reason\n```", "<!-- unclosed\nIntent: trivial a hidden reason"]) {
      const r = await evaluateIntent({ ...base, changedFiles: [asChanged("README.md")], prBody: body });
      assert.ok(!r.ok, body);
    }
  });

  it("does not guess the ticket from the branch name: only the Intent line counts", async () => {
    // a v100-release style branch has no say; an old intent merely touched in the PR is not this PR's intent
    const r = await evaluateIntent({ ...base, prBody: "", changedFiles: [asChanged("src/a.ts"), mod("docs/intents/001-docker-environment.md")] });
    assert.ok(!r.ok);
    assert.match(r.problems[0] as string, /no Intent line/);
  });

  it("fails a whitespace edit to an old intent, even when the Intent line names it", async () => {
    files["docs/intents/001-docker-environment.md"] = good;
    const ws = mod("docs/intents/001-docker-environment.md", "@@ -1,2 +1,2 @@\n-Users wait  too long\n+Users wait too long\n \n+\n");
    const r = await evaluateIntent({ ...base, prBody: "Intent: docs/intents/001-docker-environment.md", changedFiles: [asChanged("src/a.ts"), ws] });
    delete files["docs/intents/001-docker-environment.md"];
    assert.ok(!r.ok);
    assert.match(r.problems[0] as string, /only changes whitespace/);
  });

  it("fails an intent that is renamed without change, or whose diff is missing", async () => {
    const renamed: ChangedFile = { path: "docs/intents/009-thing.md", status: "renamed", additions: 0, deletions: 0, patch: null };
    const r = await evaluateIntent({ ...base, changedFiles: [renamed] });
    assert.ok(!r.ok);
    assert.match(r.problems[0] as string, /diff is not available/);
  });

  it("fails when the named intent is not in the PR, or is deleted by it", async () => {
    const other = await evaluateIntent({ ...base, prBody: "Intent: docs/intents/001-docker-environment.md" });
    assert.ok(!other.ok);
    assert.match(other.problems[0] as string, /does not add or change it/);
    const gone: ChangedFile = { path: "docs/intents/009-thing.md", status: "removed", additions: 0, deletions: 10, patch: null };
    const del = await evaluateIntent({ ...base, changedFiles: [asChanged("src/a.ts"), gone] });
    assert.ok(!del.ok);
    assert.match(del.problems[0] as string, /does not add or change it/);
  });

  it("fails on two different Intent lines, or one that is no file", async () => {
    const two = await evaluateIntent({ ...base, prBody: `${INTENT_LINE}\nIntent: trivial something small here` });
    assert.ok(!two.ok);
    assert.match(two.problems[0] as string, /different Intent lines/);
    assert.ok((await evaluateIntent({ ...base, prBody: `${INTENT_LINE}\n${INTENT_LINE}` })).ok);
    assert.ok(!(await evaluateIntent({ ...base, prBody: "Intent: the login thing" })).ok);
  });

  it("does not count the template or an unrelated doc as an intent", async () => {
    for (const p of ["docs/intents/TEMPLATE.md", "docs/tickets/009.md"]) {
      const r = await evaluateIntent({ ...base, prBody: `Intent: ${p}`, changedFiles: [asChanged(p)] });
      assert.ok(!r.ok, p);
    }
  });

  it("fails an intent missing a section, naming the file", async () => {
    files["docs/intents/009-thing.md"] = good.replace(/## How to verify[\s\S]*$/, "");
    const r = await evaluateIntent(base);
    files["docs/intents/009-thing.md"] = good;
    assert.ok(!r.ok);
    assert.match(r.problems[0] as string, /^docs\/intents\/009-thing\.md: missing section "## How to verify"/);
  });

  it("fails an intent that cannot be read at the head", async () => {
    const r = await evaluateIntent({ ...base, readAtHead: async () => null });
    assert.ok(!r.ok);
    assert.match(r.problems[0] as string, /not readable at the head/);
  });

  it("fails boilerplate: one character in every section", async () => {
    files["docs/intents/009-thing.md"] = "# 009 x\n\n## Problem\nx\n\n## Outcome\nx\n\n## Scope\n- In: x\n- Out: x\n\n## Acceptance checks\n- x\n\n## Protected areas touched\nx\n\n## How to verify\nx\n";
    const r = await evaluateIntent(base);
    files["docs/intents/009-thing.md"] = good;
    assert.ok(!r.ok);
    assert.ok(r.problems.length >= 6, r.problems.join("\n"));
  });

  it("lets a small trivial PR through with a reason, not without", async () => {
    const ok = await evaluateIntent({ ...base, changedFiles: [asChanged("README.md")], prBody: "Intent: trivial typo in README heading" });
    assert.ok(ok.ok);
    assert.equal(ok.trivial, "typo in README heading");
    for (const body of ["Intent: trivial", "Intent: trivial  ", "Intent: trivial fix", "Intent: trivial <one line why>"]) {
      const r = await evaluateIntent({ ...base, changedFiles: [asChanged("README.md")], prBody: body });
      assert.ok(!r.ok, body);
      assert.match(r.problems[0] as string, /real one-line reason/);
    }
  });

  it("limits trivial to 3 files and 50 changed lines", async () => {
    const body = "Intent: trivial small refactor here";
    assert.ok((await evaluateIntent({ ...base, prBody: body, changedFiles: big(3) })).ok);
    const four = await evaluateIntent({ ...base, prBody: body, changedFiles: big(4) });
    assert.ok(!four.ok);
    assert.match(four.problems[0] as string, /at most 3 files and 50 changed lines\); this PR changes 4 file\(s\)/);
    assert.ok((await evaluateIntent({ ...base, prBody: body, changedFiles: [{ path: "a.ts", status: "modified", additions: 30, deletions: 20, patch: "@@" }] })).ok);
    assert.ok(!(await evaluateIntent({ ...base, prBody: body, changedFiles: [{ path: "a.ts", status: "modified", additions: 30, deletions: 21, patch: "@@" }] })).ok);
    assert.ok(!(await evaluateIntent({ ...base, prBody: body, changedFiles: big(400) })).ok);
  });

  it("passes every intent in this repo", async () => {
    const dir = join(root, "docs/intents");
    const names = readdirSync(dir).filter(isIntentName);
    for (const n of names) assert.deepEqual(checkIntentText(n, readFileSync(join(dir, n), "utf8")), [], n);
  });
});

function isIntentName(n: string): boolean {
  return isIntentFile(`docs/intents/${n}`);
}
