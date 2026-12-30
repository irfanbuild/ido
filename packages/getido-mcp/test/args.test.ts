import assert from "node:assert/strict";
import { test } from "node:test";
import { HELP, parseArgs } from "../src/args.ts";

test("no arguments run the MCP server", () => {
  assert.deepEqual(parseArgs([]), { cmd: "serve", dashboard: false });
});

test("commands and their flags", () => {
  assert.deepEqual(parseArgs(["login"]), { cmd: "login", key: false, sync: true });
  assert.deepEqual(parseArgs(["login", "--key"]), { cmd: "login", key: true, sync: true });
  assert.deepEqual(parseArgs(["login", "--no-sync"]), { cmd: "login", key: false, sync: false });
  assert.deepEqual(parseArgs(["logout"]), { cmd: "logout" });
  assert.deepEqual(parseArgs(["sync"]), { cmd: "sync" });
  assert.deepEqual(parseArgs(["status"]), { cmd: "status" });
  assert.deepEqual(parseArgs(["dashboard"]), { cmd: "dashboard", open: true });
  assert.deepEqual(parseArgs(["dashboard", "--port", "5000", "--no-open"]), { cmd: "dashboard", open: false, port: 5000 });
  assert.deepEqual(parseArgs(["serve"]), { cmd: "serve", dashboard: false });
});

test("--dashboard on its own is the server with the dashboard", () => {
  assert.deepEqual(parseArgs(["--dashboard"]), { cmd: "serve", dashboard: true });
  assert.deepEqual(parseArgs(["--dashboard", "--port", "5000"]), { cmd: "serve", dashboard: true, port: 5000 });
  assert.deepEqual(parseArgs(["serve", "--dashboard"]), { cmd: "serve", dashboard: true });
});

test("help and version win over everything", () => {
  assert.deepEqual(parseArgs(["--help"]), { cmd: "help" });
  assert.deepEqual(parseArgs(["login", "-h"]), { cmd: "help" });
  assert.deepEqual(parseArgs(["help"]), { cmd: "help" });
  assert.deepEqual(parseArgs(["--version"]), { cmd: "version" });
  assert.deepEqual(parseArgs(["-v"]), { cmd: "version" });
});

test("mistakes are errors with a message, never a silent default", () => {
  const message = (argv: string[]): string => { const c = parseArgs(argv); assert.equal(c.cmd, "error"); return (c as { message: string }).message; };
  assert.match(message(["frobnicate"]), /Unknown command "frobnicate"/);
  assert.match(message(["login", "--nope"]), /Unknown option "--nope" for login/);
  assert.match(message(["status", "--key"]), /Unknown option/);
  assert.match(message(["dashboard", "--port"]), /--port needs a number/);
  assert.match(message(["dashboard", "--port", "abc"]), /--port needs a number/);
  assert.match(message(["dashboard", "--port", "70000"]), /--port needs a number/);
  assert.match(message(["sync", "--port", "5000"]), /--port is for dashboard/);
  assert.match(message(["serve", "--port", "5000"]), /--port needs --dashboard/);
});

test("the help names every command and both assistants' one-line setup", () => {
  for (const word of ["login", "logout", "sync", "status", "dashboard", "claude mcp add ido -- npx -y getido-mcp", "codex mcp add ido -- npx -y getido-mcp"]) assert.ok(HELP.includes(word), word);
});
