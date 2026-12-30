// Builds the package into dist/: the CLI as one bundled file (the app's pure TypeScript and the MCP SDK are
// inlined, so the published package has no dependencies), and the app's web build for the local dashboard.
//   node scripts/build.mjs             both (the web build runs `expo export` at the repo root, about two minutes)
//   node scripts/build.mjs --cli-only  the CLI only (tests and quick checks)
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const packageDir = join(here, "..");
const repoRoot = join(packageDir, "..", "..");
// The address the web build is made with. The dashboard server rewrites it to the real one at run time
// (src/dashboard.ts BUILT_HOST; a test keeps the two equal).
export const BUILT_HOST = "127.0.0.1:47821";

export async function buildCli(outfile = join(packageDir, "dist", "cli.mjs")) {
  await build({
    entryPoints: [join(packageDir, "src", "cli.ts")],
    outfile, bundle: true, platform: "node", target: "node20", format: "esm", legalComments: "none", logLevel: "warning",
    // Some bundled code uses require().
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  });
  return outfile;
}

// Not part of the package: the marketing page, the service worker (the local dashboard serves none), the link
// preview and host headers meant for getido.app, Expo's export notes, and the pictures expo-router ships for its
// own developer screens (npm leaves any node_modules folder out of a package anyway).
const LEAVE_OUT = ["landing", "sw.js", "_headers", "og-image.png", "metadata.json", join("assets", "node_modules")];

export async function buildWeb(outDir = join(packageDir, "dist", "web")) {
  const tmp = join(packageDir, "dist", ".web-export");
  await rm(tmp, { recursive: true, force: true });
  const result = spawnSync("npx", ["expo", "export", "--platform", "web", "--output-dir", tmp], {
    cwd: repoRoot, stdio: "inherit", env: { ...process.env, EXPO_PUBLIC_RELAY_URL: `http://${BUILT_HOST}/relay`, CI: "1" },
  });
  if (result.status !== 0) throw new Error("expo export failed");
  await rm(outDir, { recursive: true, force: true });
  await mkdir(dirname(outDir), { recursive: true });
  await cp(tmp, outDir, { recursive: true, filter: (src) => !LEAVE_OUT.includes(src.slice(tmp.length + 1)) });
  await rm(tmp, { recursive: true, force: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes("--cli-only")) await rm(join(packageDir, "dist"), { recursive: true, force: true });
  console.log(`cli: ${await buildCli()}`);
  if (!process.argv.includes("--cli-only")) {
    await buildWeb();
    console.log("web: dist/web");
  }
}
