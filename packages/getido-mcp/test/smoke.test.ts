// The MCP protocol end to end: build the real bundle, start it as a child process the way an assistant does,
// and speak JSON-RPC to it over stdio: initialize, tools/list, tools/call.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
// @ts-expect-error the build script is plain JavaScript
import { buildCli } from "../scripts/build.mjs";
import { localDateOf } from "../../../src/garmin/data/dates.ts";
import { VERSION } from "../src/version.ts";
import { tempDir, writeDemoCache } from "./helpers.ts";

test("the built bin speaks MCP over stdio: initialize, tools/list, tools/call today", async () => {
  const dir = await tempDir();
  const bin: string = await buildCli(join(dir, "cli.mjs"));
  const config = join(dir, "config");
  // The child runs on the real clock, so its cache is made for the real today.
  await writeDemoCache(join(config, "cache.json"), "Mostly steady", localDateOf(Date.now()), new Date().toISOString());

  // GETIDO_SMOKE_NODE: run the bundle on another Node (the package supports 20 and later).
  const child = spawn(process.env.GETIDO_SMOKE_NODE ?? process.execPath, [bin], { env: { ...process.env, IDO_CONFIG_DIR: config }, stdio: ["pipe", "pipe", "pipe"] });
  const lines = createInterface({ input: child.stdout });
  const waiting = new Map<number, (m: Record<string, unknown>) => void>();
  lines.on("line", (line) => {
    const m = JSON.parse(line) as { id?: number };
    if (m.id !== undefined) waiting.get(m.id)?.(m as Record<string, unknown>);
  });
  const call = (id: number, method: string, params: unknown = {}): Promise<Record<string, unknown>> =>
    new Promise((resolve) => { waiting.set(id, resolve); child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });

  try {
    const init = await call(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } }) as { result: { serverInfo: { name: string; version: string }; capabilities: { tools: unknown }; instructions: string } };
    assert.equal(init.result.serverInfo.name, "getido-mcp");
    assert.equal(init.result.serverInfo.version, VERSION);
    assert.ok(init.result.capabilities.tools);
    assert.match(init.result.instructions, /today/);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

    const list = await call(2, "tools/list") as { result: { tools: { name: string; description: string; inputSchema: { type: string } }[] } };
    assert.deepEqual(list.result.tools.map((t) => t.name), ["today", "signal", "progress", "sync", "status"]);
    for (const t of list.result.tools) { assert.equal(t.inputSchema.type, "object"); assert.ok(t.description.length > 40); }

    const today = await call(3, "tools/call", { name: "today", arguments: {} }) as { result: { content: { type: string; text: string }[]; isError?: boolean } };
    assert.equal(today.result.isError, undefined);
    assert.equal(today.result.content[0]!.type, "text");
    assert.match(today.result.content[0]!.text, /^iDo reading for /);
    assert.match(today.result.content[0]!.text, /Mostly steady today\./);
    assert.match(today.result.content[0]!.text, /typical range/);

    const bad = await call(4, "tools/call", { name: "signal", arguments: { signal: "nonsense" } }) as { result: { isError: boolean; content: { text: string }[] } };
    assert.equal(bad.result.isError, true);
    assert.match(bad.result.content[0]!.text, /signal must be one of/);
  } finally {
    child.stdin.end();
    await new Promise((resolve) => child.once("exit", resolve));
  }
});
