import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { asChanged } from "../body.ts";
import type { ChangedFile } from "../body.ts";
import { currentOverride, evaluateDocs, overrideLines, parseDocs } from "../docs.ts";
import { globToRegExp, matches } from "../glob.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const HEAD = "0123456789abcdef0123456789abcdef01234567";
const docsText = `# map
src/auth/**      docs/auth.md docs/security.md   # sign-in
src/**/*.sql     docs/db.md
packages/api/**  packages/api/README.md
`;
const allExist = async () => true;
type Over = Partial<Omit<Parameters<typeof evaluateDocs>[0], "changedFiles">> & { changedFiles?: (string | ChangedFile)[] };
const input = (over: Over = {}) => ({ docsText, prBody: "", headSha: HEAD, docExists: allExist, ...over, changedFiles: (over.changedFiles ?? []).map(asChanged) });
const gone = (path: string): ChangedFile => ({ path, status: "removed", additions: 0, deletions: 5, patch: null });

describe("globs", () => {
  it("handles ** and *", () => {
    assert.ok(matches("src/**", "src/a/b.ts"));
    assert.ok(matches("src/*.ts", "src/a.ts"));
    assert.ok(!matches("src/*.ts", "src/a/b.ts"));
    assert.ok(matches("src/**/*.sql", "src/x.sql"));
    assert.ok(matches("src/**/*.sql", "src/a/b/x.sql"));
    assert.ok(!matches("src/**/*.sql", "other/x.sql"));
    assert.ok(matches("a?c", "abc"));
    assert.ok(!matches("a?c", "a/c"));
    assert.ok(matches("a.b", "a.b"));
    assert.ok(!matches("a.b", "axb"));
    assert.ok(globToRegExp("x/**").test("x/"));
  });
});

describe("parseDocs", () => {
  it("parses rules, several docs, notes and comments", () => {
    const r = parseDocs(docsText);
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.rules[0], { line: 2, pattern: "src/auth/**", docs: ["docs/auth.md", "docs/security.md"] });
    assert.equal(r.rules.length, 3);
  });
  it("fails a rule with no doc", () => {
    assert.match(parseDocs("src/**\n").errors[0]?.message as string, /names no doc/);
  });
  it("fails bad doc and pattern paths", () => {
    for (const line of ["src/** /etc/x.md", "src/** ../x.md", "src/** docs/*.md", "src/** docs/", "/abs/** a.md", "../up/** a.md", "src/** a\\b.md"]) {
      assert.equal(parseDocs(line + "\n").errors.length, 1, line);
    }
  });
  it("reads quoted doc paths with spaces, and notes after them", () => {
    const r = parseDocs('src/** "docs/my doc.md" docs/b.md  # note with "quote\n"src/with space/**" "docs/x y.md"\n');
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.rules[0]?.docs, ["docs/my doc.md", "docs/b.md"]);
    assert.equal(r.rules[1]?.pattern, "src/with space/**");
    assert.deepEqual(r.rules[1]?.docs, ["docs/x y.md"]);
  });
  it("fails an unterminated quote and still splits unquoted paths", () => {
    assert.match(parseDocs('src/** "docs/my doc.md\n').errors[0]?.message as string, /unterminated/);
    assert.deepEqual(parseDocs("src/** docs/my doc.md\n").rules[0]?.docs, ["docs/my", "doc.md"]);
  });
  it("fails an empty map", () => {
    assert.ok(parseDocs("").errors.length > 0);
    assert.ok(parseDocs("# only a comment\n").errors.length > 0);
  });
});

describe("overrides", () => {
  it("binds Docs-unchanged to the head commit", () => {
    const body = `Docs-unchanged: ${HEAD.slice(0, 12)} generated file, no doc covers it`;
    assert.equal(currentOverride(body, HEAD)?.reason, "generated file, no doc covers it");
    assert.equal(currentOverride(body, "f".repeat(40)), null); // older commit
    assert.equal(currentOverride(body, "abc"), null); // no trustworthy head
    assert.equal(currentOverride(`- docs-unchanged: ${HEAD} ok but short`, HEAD)?.reason, "ok but short");
  });
  it("needs a sha and a real reason", () => {
    assert.deepEqual(overrideLines("Docs-unchanged: just because"), []);
    assert.deepEqual(overrideLines(`Docs-unchanged: ${HEAD.slice(0, 12)} no`), []);
    assert.deepEqual(overrideLines(`Docs-unchanged: ${HEAD.slice(0, 12)}`), []);
    assert.deepEqual(overrideLines(`mention Docs-unchanged: ${HEAD.slice(0, 12)} in the middle of a line`), []);
  });
  it("ignores an override hidden in an HTML comment or a code fence", () => {
    const line = `Docs-unchanged: ${HEAD.slice(0, 12)} nothing to document here`;
    assert.deepEqual(overrideLines(`<!--\n${line}\n-->`), []);
    assert.deepEqual(overrideLines(`<!-- ${"x"} -->\n<!--\n${line}`), []);
    assert.deepEqual(overrideLines("```\n" + line + "\n```"), []);
    assert.equal(currentOverride(`<!--\n${line}\n-->`, HEAD), null);
    assert.equal(overrideLines(`<!-- c -->\n${line}`).length, 1);
  });
});

describe("evaluateDocs", () => {
  it("passes when no mapped area changed", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["README.md", "src/other/x.ts"] }));
    assert.deepEqual(r.problems, []);
    assert.equal(r.touched.length, 0);
  });

  it("fails when a mapped area changed and no doc did, with a clear message", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["src/auth/login.ts"] }));
    assert.ok(!r.ok);
    assert.equal(r.problems.length, 1);
    assert.match(r.problems[0] as string, /src\/auth\/login\.ts changed \(rule "src\/auth\/\*\*"\)/);
    assert.match(r.problems[0] as string, /docs\/auth\.md, docs\/security\.md/);
    assert.match(r.problems[0] as string, new RegExp(`Docs-unchanged: ${HEAD.slice(0, 12)} <reason>`));
  });

  it("passes when one of the mapped docs changed", async () => {
    for (const doc of ["docs/auth.md", "docs/security.md"]) {
      const r = await evaluateDocs(input({ changedFiles: ["src/auth/login.ts", doc] }));
      assert.ok(r.ok, doc);
    }
  });

  it("does not accept a doc mapped to a different rule", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["src/auth/login.ts", "docs/db.md"] }));
    assert.ok(!r.ok);
  });

  it("does not let an intent file satisfy the gate: new, edited or deleted", async () => {
    const edited: ChangedFile = { path: "docs/intents/001-docker-environment.md", status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-a\n+a " };
    for (const intent of ["docs/intents/009-thing.md", edited, gone("docs/intents/001-docker-environment.md"), "docs/intents/TEMPLATE.md"]) {
      const r = await evaluateDocs(input({ changedFiles: ["src/auth/login.ts", intent] }));
      assert.ok(!r.ok, JSON.stringify(intent));
      assert.match(r.problems[0] as string, /An intent file does not count/);
    }
  });

  it("does not count a deleted doc as an update", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["src/auth/login.ts", gone("docs/auth.md")] }));
    assert.ok(!r.ok);
  });

  it("a hidden Docs-unchanged line does not excuse anything", async () => {
    const line = `Docs-unchanged: ${HEAD} nothing to document here`;
    for (const prBody of [`<!--\n${line}\n-->`, "<!-- x -->\n```\n" + line + "\n```"]) {
      const r = await evaluateDocs(input({ changedFiles: ["src/auth/login.ts"], prBody }));
      assert.ok(!r.ok, prBody);
      assert.equal(r.override, null);
    }
  });

  it("the first matching rule governs a file; a catch-all does not add a second demand", async () => {
    const text = "src/auth/** docs/auth.md\nsrc/** docs/src.md\n";
    assert.ok((await evaluateDocs(input({ docsText: text, changedFiles: ["src/auth/a.ts", "docs/auth.md"] }))).ok);
    const other = await evaluateDocs(input({ docsText: text, changedFiles: ["src/auth/a.ts", "src/b.ts", "docs/auth.md"] }));
    assert.ok(!other.ok);
    assert.match(other.problems[0] as string, /src\/b\.ts changed \(rule "src\/\*\*"\)/);
  });

  it("works with a doc path with spaces", async () => {
    const text = 'src/** "docs/my doc.md"\n';
    assert.ok(!(await evaluateDocs(input({ docsText: text, changedFiles: ["src/a.ts"] }))).ok);
    assert.ok((await evaluateDocs(input({ docsText: text, changedFiles: ["src/a.ts", "docs/my doc.md"] }))).ok);
    const missing = await evaluateDocs(input({ docsText: text, changedFiles: ["README.md"], docExists: async (p) => p !== "docs/my doc.md" }));
    assert.match(missing.problems[0] as string, /points at docs\/my doc\.md, which does not exist/);
  });

  it("reports each unsatisfied rule", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["src/auth/login.ts", "src/db/x.sql", "packages/api/a.ts", "packages/api/README.md"] }));
    assert.equal(r.problems.length, 2);
  });

  it("counts a rename out of a mapped area (previous name in the changed list)", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["moved/login.ts", "src/auth/login.ts"] }));
    assert.ok(!r.ok);
  });

  it("lets a current-head override through, but not an older one", async () => {
    const files = ["src/auth/login.ts"];
    const ok = await evaluateDocs(input({ changedFiles: files, prBody: `Docs-unchanged: ${HEAD.slice(0, 12)} refactor only, behaviour same` }));
    assert.ok(ok.ok);
    assert.equal(ok.override?.reason, "refactor only, behaviour same");
    const stale = await evaluateDocs(input({ changedFiles: files, prBody: `Docs-unchanged: ${"f".repeat(12)} refactor only, behaviour same` }));
    assert.ok(!stale.ok);
    assert.match(stale.problems[0] as string, /names an older commit/);
    const noReason = await evaluateDocs(input({ changedFiles: files, prBody: `Docs-unchanged: ${HEAD.slice(0, 12)}` }));
    assert.ok(!noReason.ok);
  });

  it("fails a rule that points at a missing doc, even with an override and an untouched area", async () => {
    const docExists = async (p: string) => p !== "docs/security.md";
    const r = await evaluateDocs(input({ changedFiles: ["README.md"], docExists }));
    assert.ok(!r.ok);
    assert.match(r.problems[0] as string, /rule "src\/auth\/\*\*" points at docs\/security\.md, which does not exist/);
    const o = await evaluateDocs(input({ changedFiles: ["src/auth/login.ts"], docExists, prBody: `Docs-unchanged: ${HEAD} not needed here at all` }));
    assert.ok(!o.ok, "an override excuses stale docs, not a broken map");
  });

  it("fails closed when existence cannot be checked", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["README.md"], docExists: async () => { throw new Error("HTTP 502"); } }));
    assert.ok(!r.ok);
    assert.match(r.problems.join("\n"), /could not check that docs\/auth\.md exists \(HTTP 502\); failing closed/);
  });

  it("fails on a broken or empty map", async () => {
    assert.ok(!(await evaluateDocs(input({ docsText: "src/**\n" }))).ok);
    assert.ok(!(await evaluateDocs(input({ docsText: "" }))).ok);
  });
});

describe("this repo's DOCMAP", () => {
  const text = readFileSync(join(root, "DOCMAP"), "utf8");
  const parsed = parseDocs(text);

  it("parses clean", () => {
    assert.deepEqual(parsed.errors, []);
    assert.ok(parsed.rules.length > 0);
  });

  it("points only at docs that exist", () => {
    for (const r of parsed.rules) for (const d of r.docs) assert.ok(existsSync(join(root, d)), `${r.pattern} -> ${d}`);
  });

  it("covers the checks, so changing them needs a doc change", async () => {
    const r = await evaluateDocs({ docsText: text, changedFiles: [asChanged("ci/checks/docs.ts")], prBody: "", headSha: HEAD, docExists: allExist });
    assert.ok(!r.ok);
    assert.ok((await evaluateDocs({ docsText: text, changedFiles: ["ci/checks/docs.ts", "ci/README.md"].map(asChanged), prBody: "", headSha: HEAD, docExists: allExist })).ok);
  });

  // ido: the pipeline maps to ci/README.md, the app (Expo at the root, Firebase, native projects) to docs/architecture.md.
  it("covers every area: the pipeline, the template, the app, release config and Firebase rules", async () => {
    const areas: [string, string][] = [
      ["ci/README.md", "ci/checks/x.ts"], ["ci/README.md", ".github/workflows/x.yml"], ["ci/README.md", "docs/intents/TEMPLATE.md"],
      ["ci/README.md", "packages/gates/src/a.ts"], ["ci/README.md", "pnpm-workspace.yaml"],
      ["docs/architecture.md", "src/garmin/auth/login.ts"], ["docs/architecture.md", "app/(tabs)/index.tsx"], ["docs/architecture.md", "android/app/build.gradle"],
      ["docs/architecture.md", "ios/ido/Info.plist"], ["docs/architecture.md", "app.json"], ["docs/architecture.md", "app.config.ts"], ["docs/architecture.md", "eas.json"],
      ["docs/architecture.md", "firebase.json"], ["docs/architecture.md", "firestore.rules"], ["docs/architecture.md", "storage.rules"], ["docs/architecture.md", "packages/new-thing/a.ts"],
    ];
    for (const [doc, f] of areas) {
      const r = await evaluateDocs({ docsText: text, changedFiles: [asChanged(f)], prBody: "", headSha: HEAD, docExists: allExist });
      assert.ok(!r.ok, f);
      assert.equal(r.touched.length, 1, f);
      assert.ok((await evaluateDocs({ docsText: text, changedFiles: [asChanged(f), asChanged(doc)], prBody: "", headSha: HEAD, docExists: allExist })).ok, `${f} -> ${doc}`);
    }
    assert.ok(!(await evaluateDocs({ docsText: text, changedFiles: [asChanged("packages/gates/src/a.ts"), asChanged("docs/architecture.md")], prBody: "", headSha: HEAD, docExists: allExist })).ok, "the checker's doc is ci/README.md, not the catch-all");
    assert.ok(!(await evaluateDocs({ docsText: text, changedFiles: [asChanged("src/a.ts"), asChanged("README.md")], prBody: "", headSha: HEAD, docExists: allExist })).ok, "app code needs docs/architecture.md, not the README");
  });
});

describe("review fixes", () => {
  const ws = (path: string): ChangedFile => ({ path, status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-# Title\n+# Title \n" });
  const ren = (path: string): ChangedFile => ({ path, status: "renamed", additions: 0, deletions: 0, patch: "" });
  const real = (path: string): ChangedFile => ({ path, status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-old line\n+new line\n" });

  it("a whitespace-only edit to a mapped doc does not satisfy the gate", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["packages/api/x.ts", ws("packages/api/README.md")] }));
    assert.equal(r.ok, false);
  });
  it("a pure rename onto a mapped doc does not satisfy the gate", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["packages/api/x.ts", ren("packages/api/README.md")] }));
    assert.equal(r.ok, false);
  });
  it("a real content change to the mapped doc still satisfies the gate", async () => {
    const r = await evaluateDocs(input({ changedFiles: ["packages/api/x.ts", real("packages/api/README.md")] }));
    assert.equal(r.ok, true);
  });
  it("an override whose reason is only zero-width characters is ignored", () => {
    const z = "​".repeat(8);
    assert.equal(currentOverride(`Docs-unchanged: ${HEAD.slice(0, 12)} ${z}`, HEAD), null);
    assert.equal(currentOverride(`Docs-unchanged: ${HEAD.slice(0, 12)} wordy​wordy`, HEAD), null);
    assert.ok(currentOverride(`Docs-unchanged: ${HEAD.slice(0, 12)} only tests changed`, HEAD));
  });
});
