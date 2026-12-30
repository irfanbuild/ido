// Runs before `npm publish` (prepublishOnly): the package is only the build output, so refuse to publish without it.
import { access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const file of ["dist/cli.mjs", "dist/web/index.html"]) {
  try { await access(join(root, file)); } catch {
    console.error(`${file} is missing. Build first: pnpm --filter getido-mcp build`);
    process.exit(1);
  }
}
