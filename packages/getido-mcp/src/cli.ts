#!/usr/bin/env node
// The entry point: the only file that touches process.
import { fileURLToPath } from "node:url";
import { parseArgs } from "./args.ts";
import { openBrowser } from "./browser.ts";
import { run } from "./main.ts";
import { openRuntime } from "./runtime.ts";

// The server and the dashboard stop cleanly (saving the cache); every other command just ends on Ctrl-C.
const graceful = ["serve", "dashboard"].includes(parseArgs(process.argv.slice(2)).cmd);
const stopped = new Promise<void>((resolve) => {
  process.once("SIGINT", graceful ? resolve : () => process.exit(130));
  process.once("SIGTERM", graceful ? resolve : () => process.exit(143));
});

const code = await run(process.argv.slice(2), {
  stdin: process.stdin as never, stdout: process.stdout, stderr: process.stderr,
  runtime: () => openRuntime(), webDir: fileURLToPath(new URL("./web/", import.meta.url)), openBrowser: (url) => openBrowser(url), stopped,
});
process.exit(code);
