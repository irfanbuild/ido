import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { approvalLines, approvalLogins, evaluate, globToRegExp, matches, ownerProblem, parseProtected, REQUIRED_PATTERNS, touchedRules } from "../src/protected.ts";

const base = REQUIRED_PATTERNS.map((p) => `${p} @irfanbuild`).join("\n");
const people = async (login: string) => ["irfanbuild", "octocat"].includes(login);

describe("parseProtected", () => {
  it("parses rules, notes and comments", () => {
    const r = parseProtected(`# header\n${base}\n\n**/migrations/** @octocat  # db schema\n`);
    expect(r.errors).toEqual([]);
    expect(r.rules).toContainEqual({ line: 7, pattern: "**/migrations/**", owner: "octocat" });
  });

  it("fails a rule with no owner", () => {
    const r = parseProtected(`${base}\nsecrets/**\n`);
    expect(r.errors.map((e) => e.message)).toEqual(['rule "secrets/**" has no owner']);
  });

  it("fails owners that are nobody", () => {
    for (const o of ["nobody", "@nobody", "@", "@none", "@TBD", "@github-actions", "@claude", "@a b", "@-bad", "@bad-", "@x".padEnd(50, "x")]) {
      const r = parseProtected(`${base}\nsecrets/** ${o}\n`);
      expect(r.errors.length, o).toBeGreaterThan(0);
    }
  });

  it("fails two owners on one rule and bad patterns", () => {
    expect(parseProtected(`${base}\nsecrets/** @a @b\n`).errors).toHaveLength(1);
    expect(parseProtected(`${base}\n/etc/** @irfanbuild\n`).errors).toHaveLength(1);
    expect(parseProtected(`${base}\n../x @irfanbuild\n`).errors).toHaveLength(1);
  });

  it("fails an empty list and a list missing the pipeline rules", () => {
    expect(parseProtected("").errors.length).toBeGreaterThan(0);
    expect(parseProtected("# only a comment\n").errors.length).toBeGreaterThan(0);
    const noPipeline = parseProtected("PROTECTED @irfanbuild\n");
    expect(noPipeline.errors.map((e) => e.message).join()).toContain(".github/workflows/**");
  });
});

describe("ownerProblem", () => {
  it("accepts real-looking logins", () => {
    expect(ownerProblem("irfanbuild")).toBeNull();
    expect(ownerProblem("a")).toBeNull();
  });
});

describe("globs", () => {
  it("handles ** and *", () => {
    expect(matches(".github/workflows/**", ".github/workflows/gates.yml")).toBe(true);
    expect(matches(".github/workflows/**", ".github/workflows/sub/x.yml")).toBe(true);
    expect(matches(".github/workflows/**", ".github/other.yml")).toBe(false);
    expect(matches("**/migrations/**", "migrations/001.sql")).toBe(true);
    expect(matches("**/migrations/**", "packages/db/migrations/001.sql")).toBe(true);
    expect(matches("**/migrations/**", "packages/db/migrationsx/001.sql")).toBe(false);
    expect(matches("PROTECTED", "PROTECTED")).toBe(true);
    expect(matches("PROTECTED", "docs/PROTECTED")).toBe(false);
    expect(matches("*.pem", "key.pem")).toBe(true);
    expect(matches("*.pem", "a/key.pem")).toBe(false);
    expect(matches("**/*.pem", "a/b/key.pem")).toBe(true);
    expect(matches("**/*.pem", "key.pem")).toBe(true);
    expect(matches("a?c", "abc")).toBe(true);
    expect(matches("a?c", "a/c")).toBe(false);
  });

  it("escapes regex characters", () => {
    expect(globToRegExp("a.b+c").test("a.b+c")).toBe(true);
    expect(globToRegExp("a.b+c").test("axb+c")).toBe(false);
  });
});

const HEAD = "0123456789abcdef0123456789abcdef01234567";
const OLD = "fedcba9876543210fedcba9876543210fedcba98";

describe("approvalLogins", () => {
  it("finds approval lines that name the head commit", () => {
    const body = `Summary\n\nApproved-by: @IrfanBuild ${HEAD}\n- Approved-by: @octocat ${HEAD.toUpperCase()}  \n`;
    expect([...approvalLogins(body, HEAD)].sort()).toEqual(["irfanbuild", "octocat"]);
  });

  it("an approval for an older commit or with no commit does not count", () => {
    expect(approvalLogins(`Approved-by: @irfanbuild ${OLD}`, HEAD).size).toBe(0);
    expect(approvalLogins("Approved-by: @irfanbuild", HEAD).size).toBe(0);
    for (const n of [6, 7, 8, 11, 12, 20, 39]) expect(approvalLogins(`Approved-by: @irfanbuild ${HEAD.slice(0, n)}`, HEAD).size, `${n} chars`).toBe(0); // only all 40 count
    expect(approvalLines(`Approved-by: @irfanbuild ${HEAD.slice(0, 12)}`)).toEqual([]);
    expect(approvalLogins(`Approved-by: @irfanbuild ${HEAD}`, HEAD).size).toBe(1);
    expect(approvalLogins(`Approved-by: @irfanbuild ${HEAD}0`, HEAD).size).toBe(0); // 41 chars
    expect(approvalLines(`Approved-by: @irfanbuild ${OLD}`)).toEqual([{ login: "irfanbuild", sha: OLD }]);
  });

  it("no trustworthy head sha means nothing is approved", () => {
    for (const head of ["", "abc", HEAD.slice(0, 39), undefined as unknown as string]) {
      expect(approvalLogins(`Approved-by: @irfanbuild ${HEAD}`, head).size, String(head)).toBe(0);
    }
  });

  it("ignores lines that are not a clean approval", () => {
    const h = HEAD;
    for (const body of [`approved by @irfanbuild ${h}`, `I am Approved-by: @irfanbuild ${h}`, `Approved-by: irfanbuild ${h}`, `Approved-by: @irfanbuild ${h} please`, `> Approved-by: @irfanbuild ${h}`, `\`Approved-by: @irfanbuild ${h}\``, ""]) {
      expect(approvalLogins(body, HEAD).size, body).toBe(0);
    }
    expect(approvalLogins(undefined as unknown as string, HEAD).size).toBe(0);
  });
});

describe("touchedRules", () => {
  it("lists rules with the files that hit them", () => {
    const { rules } = parseProtected(base);
    const t = touchedRules(rules, ["README.md", "ci/Dockerfile", "ci/runner/docker"]);
    expect(t).toHaveLength(1);
    expect(t[0]?.files).toEqual(["ci/Dockerfile", "ci/runner/docker"]);
  });
});

describe("evaluate", () => {
  const run = (over: Partial<Parameters<typeof evaluate>[0]>) =>
    evaluate({ protectedText: base, changedFiles: ["README.md"], prBody: "", headSha: HEAD, ownerIsPerson: people, ...over });

  it("passes when nothing protected changes", async () => {
    const r = await run({});
    expect(r.ok).toBe(true);
    expect(r.touched).toEqual([]);
  });

  it("fails a protected change with no approval line", async () => {
    const r = await run({ changedFiles: [".github/workflows/gates.yml"], prBody: "just a change" });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain(`Approved-by: @irfanbuild ${HEAD}`);
  });

  it("passes a protected change with the owner's approval line", async () => {
    const r = await run({ changedFiles: [".github/workflows/gates.yml"], prBody: `x\nApproved-by: @irfanbuild ${HEAD}\n` });
    expect(r.ok).toBe(true);
  });

  it("a push after approval needs a new approval", async () => {
    const r = await run({ changedFiles: ["ci/runner/docker"], prBody: `Approved-by: @irfanbuild ${OLD}` });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("older commit");
  });

  it("an approval from someone else does not count", async () => {
    const r = await run({ protectedText: `${base}\nsecrets/** @octocat`, changedFiles: ["secrets/a.txt"], prBody: `Approved-by: @irfanbuild ${HEAD}` });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("@octocat");
  });

  it("needs one approval per distinct owner", async () => {
    const text = `${base}\nsecrets/** @octocat`;
    const files = [".github/workflows/x.yml", "secrets/a"];
    expect((await run({ protectedText: text, changedFiles: files, prBody: `Approved-by: @irfanbuild ${HEAD}` })).ok).toBe(false);
    expect((await run({ protectedText: text, changedFiles: files, prBody: `Approved-by: @irfanbuild ${HEAD}\nApproved-by: @octocat ${HEAD}` })).ok).toBe(true);
  });

  it("a rename out of a protected path counts (caller passes both names)", async () => {
    const r = await run({ changedFiles: ["ci/Dockerfile", "docs/Dockerfile"], prBody: "" });
    expect(r.ok).toBe(false);
  });

  it("fails when a rule points at nobody, even if the PR touches nothing protected", async () => {
    const r = await run({ protectedText: `${base}\nsecrets/** nobody` });
    expect(r.ok).toBe(false);
  });

  it("fails when an owner is not a real human account", async () => {
    const r = await run({ protectedText: `${base}\nsecrets/** @ghost-writer-123` });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("not an existing human GitHub account");
  });

  it("fails closed when the owner lookup throws", async () => {
    const r = await run({ ownerIsPerson: async () => { throw new Error("HTTP 500"); } });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("failing closed");
  });

  it("fails when the pipeline rules were dropped from PROTECTED", async () => {
    const r = await run({ protectedText: "PROTECTED @irfanbuild\n" });
    expect(r.ok).toBe(false);
  });
});

describe("this repo's PROTECTED file", () => {
  const text = readFileSync(join(import.meta.dirname, "../../../PROTECTED"), "utf8");
  it("parses with no errors", () => {
    expect(parseProtected(text).errors).toEqual([]);
  });
  it("protects the gates themselves: workflows, the list, the checker, the runner", () => {
    const { rules } = parseProtected(text);
    for (const f of [".github/workflows/gates.yml", ".github/workflows/protected-paths.yml", "PROTECTED", "packages/gates/src/protected.ts", "packages/gates/src/cli.ts", "packages/gates/src/permissions.ts", "packages/gates/package.json", "ci/runner/docker", "ci/self-hosted/runner/docker", "ci/self-hosted/Dockerfile", "ci/README.md", "pnpm-workspace.yaml"]) {
      expect(touchedRules(rules, [f]).length, f).toBeGreaterThan(0);
    }
  });
  it("protects every file that defines what the gates run, and the metrics", () => {
    const { rules } = parseProtected(text);
    for (const f of [
      "package.json", "packages/gates/package.json", "packages/paperclip-docker-env/package.json", "packages/new-pkg/package.json", "ci/checks/package.json",
      "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc", "packages/gates/.npmrc",
      ".pnpmfile.cjs", ".pnpmfile.mjs", "packages/gates/.pnpmfile.cjs", ".semgrepignore", "packages/paperclip-docker-env/src/review/.semgrepignore",
      "tsconfig.json", "tsconfig.base.json", "packages/gates/tsconfig.json", "packages/paperclip-docker-env/tsconfig.build.json",
      "vitest.config.ts", "packages/gates/vitest.config.ts", "packages/paperclip-docker-env/vitest.docker.config.ts", "packages/x/vitest.workspace.ts", "vite.config.mts", "packages/x/vite.config.js",
      "postcss.config.mjs", "packages/paperclip-docker-env/postcss.config.cjs", "packages/x/postcss.config.ts", ".postcssrc", "packages/x/.postcssrc.json", "packages/x/.postcssrc.js",
      "babel.config.js", "packages/x/babel.config.cjs", ".babelrc", "packages/x/.babelrc.json", "tailwind.config.ts", "packages/x/tailwind.config.js",
      ".env", ".env.test", ".env.local", "packages/x/.env", "packages/x/.env.production.local", ".nvmrc", "packages/x/.nvmrc", ".node-version", "packages/x/.node-version",
      "metrics/audit.jsonl", "metrics/2026/numbers.csv", "node_modules/bufferutil.js", "node_modules", "packages/a/node_modules", "packages/a/node_modules/x.js", "node_modules/.pnpm/ws/index.js",
    ]) {
      expect(touchedRules(rules, [f]).length, f).toBeGreaterThan(0);
    }
    // not over-broad
    expect(touchedRules(rules, ["README.md", "packages/paperclip-docker-env/src/index.ts", "docs/metrics.md", "docs/package.json.md", "docs/env.md", "docs/postcss.md"])).toEqual([]);
  });
  it("every real config file in the repo is covered", () => {
    const { rules } = parseProtected(text);
    const root = join(import.meta.dirname, "../../..");
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name === ".git") continue;
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) walk(rel);
        else if (/^(package\.json|\.npmrc|\.pnpmfile.*|\.semgrepignore|pnpm-lock\.yaml|tsconfig.*\.json|vite(st)?\..*config.*|vitest\.workspace\..*|postcss\.config\..*|\.postcssrc.*|babel\.config\..*|\.babelrc.*|tailwind\.config\..*|\.env.*|\.nvmrc|\.node-version)$/.test(e.name)) found.push(rel);
      }
    };
    walk("");
    expect(found.length).toBeGreaterThan(4);
    for (const f of found) expect(touchedRules(rules, [f]).length, f).toBeGreaterThan(0);
  });
  it("every pnpm install in a workflow skips the pnpmfile and install scripts, and gates.yml stops the pre-run install", () => {
    const dir = join(import.meta.dirname, "../../../.github/workflows");
    const installs: string[] = [];
    for (const f of readdirSync(dir)) {
      for (const line of readFileSync(join(dir, f), "utf8").split("\n")) {
        if (/\bpnpm install\b/.test(line) && !line.trim().startsWith("#")) installs.push(`${f}: ${line.trim()}`);
      }
    }
    const gates = readFileSync(join(dir, "gates.yml"), "utf8");
    // `pnpm test` and `pnpm typecheck` run their own pre-run install unless this is off.
    for (const k of ['pnpm_config_verify_deps_before_run: "false"', 'pnpm_config_ignore_pnpmfile: "true"', 'pnpm_config_ignore_scripts: "true"']) expect(gates, k).toContain(k);
    expect(installs.length).toBeGreaterThan(1);
    for (const l of installs) {
      expect(l, l).toContain("--ignore-pnpmfile");
      expect(l, l).toContain("--ignore-scripts");
    }
  });
});
