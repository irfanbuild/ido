// Each tool's output from a fake cache (the app's made-up demo data), through the real MCP server and a real
// MCP client over an in-memory pipe.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Clock } from "../../../src/garmin/data/index.ts";
import { createServer, TOOLS } from "../src/server.ts";
import { createSyncer } from "../src/syncer.ts";
import { garminFetch, PASSWORD, runtimeIn, tempDir, USERNAME, writeDemoCache } from "./helpers.ts";

async function connect(dir: string, extra: Parameters<typeof runtimeIn>[1] = {}, clock?: Clock) {
  const rt = await runtimeIn(dir, extra);
  const syncer = createSyncer(rt, clock ? { clock } : {});
  const server = createServer({ rt, syncer });
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const text = async (name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> => {
    const res = (await client.callTool({ name, arguments: args })) as { content: { type: string; text: string }[]; isError?: boolean };
    assert.equal(res.content.length, 1);
    assert.equal(res.content[0]!.type, "text");
    return { text: res.content[0]!.text, isError: res.isError === true };
  };
  return { rt, client, text };
}

async function withDemo(day: string) {
  const dir = await tempDir();
  await writeDemoCache(join(dir, "cache.json"), day);
  return connect(dir);
}

test("tools/list: five small tools, each described, read-only except sync", async () => {
  const { client } = await withDemo("All clear");
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name), ["today", "signal", "progress", "sync", "status"]);
  assert.equal(tools.length, TOOLS.length);
  for (const t of tools) {
    assert.ok(t.description && t.description.length > 60, t.name);
    assert.equal(t.inputSchema.type, "object");
    assert.equal(t.annotations?.readOnlyHint, t.name !== "sync", t.name);
    assert.equal(t.annotations?.openWorldHint, t.name === "sync", t.name);
  }
  const signal = tools.find((t) => t.name === "signal")!;
  assert.deepEqual(signal.inputSchema.required, ["signal"]);
  assert.ok((signal.inputSchema.properties as { signal: { enum: string[] } }).signal.enum.includes("body_battery"));
});

test("today, all clear: the app's words for the hero, signals, what came with it and Today's Focus", async () => {
  const { text } = await withDemo("All clear");
  const { text: out, isError } = await text("today");
  assert.equal(isError, false);
  assert.match(out, /^iDo reading for Sun 27 Dec\n/);
  assert.match(out, /Your body is ready\. 5 of 5 signals are in your usual or better\./);
  assert.match(out, /Verdict: all clear\./);
  assert.match(out, /- HRV: 47 ms\. Within your typical range \(42–50\)\./);
  assert.match(out, /- Sleep: 7h 20m\. Within your typical range \(6h 36m–7h 54m\)\./);
  assert.match(out, /Today's Focus\n- Good day to push\./);
  assert.match(out, /Steps 6,100: 2,100 below your 14-day average \(8,200\)\./);
  assert.match(out, /Last synced just now\./);
});

test("today, mostly steady and recovery low: the verdict and the reason for what is off", async () => {
  const steady = (await (await withDemo("Mostly steady")).text("today")).text;
  assert.match(steady, /Mostly steady today\. 1 of 5 signals is off your usual\./);
  assert.match(steady, /Verdict: mostly steady\./);
  assert.match(steady, /- HRV: 40 ms\. 2 ms below your typical range \(42–50\)\. A short night, stress or a hard session often does this\./);
  const low = (await (await withDemo("Recovery low")).text("today")).text;
  assert.match(low, /Take it gently today\. 4 of 5 signals are off your usual\./);
  assert.match(low, /Verdict: recovery low\./);
  assert.match(low, /Sleep: 8h 20m\. 26 min above your typical range \(6h 36m–7h 54m\)\./);
  assert.match(low, /Body Battery: 45 peak yesterday\. 32 well below your typical range \(77–93\)\. Today's is still building\./);
  assert.match(low, /- Keep training easy\./);
});

test("signal: day, week, 4 weeks and 3 months, with the usual band and what changed", async () => {
  const { text } = await withDemo("Recovery low");
  const week = (await text("signal", { signal: "sleep" })).text;
  assert.match(week, /^Sleep, last 7 days\n/);
  assert.match(week, /Latest, Sun 27 Dec: 8h 20m\. 26 min above your typical range \(6h 36m–7h 54m\)\./);
  assert.match(week, /7-day average 7h 24m\. Within your typical range/);
  assert.match(week, /The 7-day average is up 13m on the 7 days before\./);
  assert.match(week, /Day by day\n- Mon 21 Dec: 7h 15m\n/);
  assert.match(week, /- Sun 27 Dec: 8h 20m \(over your typical range\)/);
  assert.match(week, /What it came with \(patterns in your own last 28 days, never a cause\)/);

  const month = (await text("signal", { signal: "hrv", period: "4_weeks" })).text;
  assert.match(month, /^HRV status, last 4 weeks\n/);
  assert.match(month, /4-week average 46 ms\./);
  assert.match(month, /Week by week[^\n]*\n- Week ending Sun 27 Dec: 45 ms \(7 days\)/);

  const quarter = (await text("signal", { signal: "stress", period: "3_months" })).text;
  assert.match(quarter, /^Stress, last 3 months\n/);
  assert.match(quarter, /3-month average/);
  assert.equal((quarter.match(/- Week ending/g) ?? []).length, 13);

  const day = (await text("signal", { signal: "steps", period: "day", date: "2026-12-20" })).text;
  assert.match(day, /^Steps, Sun 20 Dec\n/);
  assert.match(day, /Value: [\d,]+ steps\./);

  for (const s of ["hrv", "resting_heart_rate", "body_battery", "stress", "steps", "training_readiness"]) {
    const r = await text("signal", { signal: s });
    assert.equal(r.isError, false, s);
    assert.doesNotMatch(r.text, /undefined|NaN/, s);
  }
});

test("signal: bad input is an error the assistant can read, a date outside the 90 days is a plain answer", async () => {
  const { text } = await withDemo("All clear");
  const a = await text("signal", { signal: "vo2" });
  assert.equal(a.isError, true);
  assert.match(a.text, /signal must be one of: sleep, hrv, resting_heart_rate, body_battery, stress, steps, training_readiness\./);
  assert.equal((await text("signal", { signal: "sleep", period: "year" })).isError, true);
  assert.equal((await text("signal", { signal: "sleep", period: "day", date: "20-12-2026" })).isError, true);
  const old = await text("signal", { signal: "sleep", period: "day", date: "2025-01-01" });
  assert.equal(old.isError, false);
  assert.match(old.text, /holds no sleep for 2025-01-01\. It keeps the last 90 days, up to 2026-12-27\./);
});

test("progress: headline, lifts with PRs, the streak and the five badges", async () => {
  const { text } = await withDemo("All clear");
  const q = (await text("progress", { range: "quarter" })).text;
  assert.match(q, /^Strength progress, last 3 months \(to Sun 27 Dec\)\n/);
  assert.match(q, /Your weekly volume is up 67%\./);
  assert.match(q, /- Back squat: 25 sessions, 60 kg to 75 kg, PR, \+25%\./);
  assert.match(q, /- Overhead press: 22 sessions, 30 kg to 30 kg, steady, 0%\./);
  assert.match(q, /Overhead press has stayed at 30 kg for 22 sessions\./);
  assert.match(q, /Streak: 4 weeks/);
  assert.match(q, /- Ten sessions: earned Fri 23 Oct\./);
  assert.match(q, /- Fifty sessions: 35 \/ 50 sessions\./);
  assert.doesNotMatch(q, /\.\./);
  const m = (await text("progress")).text;
  assert.match(m, /^Strength progress, last 30 days/);
  assert.equal((await text("progress", { range: "year" })).isError, true);
});

test("status: signed out, no data", async () => {
  const { text, rt } = await connect(await tempDir());
  const s = (await text("status")).text;
  assert.match(s, /^Not signed in\. Run `npx getido-mcp login` in a terminal\./);
  assert.match(s, /No days held yet\./);
  assert.match(s, /Never synced\./);
  // The assistant is never told where the tokens are; the terminal command says (main.test.ts).
  assert.doesNotMatch(s, /tokens\.json|cache\.json|\.config|getido\//);
  assert.ok(!s.includes(rt.dir));
});

test("status with data and no sign-in, and every reading tool on an empty cache says what to do", async () => {
  const withData = await withDemo("All clear");
  const s = (await withData.text("status")).text;
  assert.match(s, /Days held: 90 \(2026-09-29 to 2026-12-27\)\. Strength sessions: 35\./);
  assert.match(s, /Last synced \d+ (hours?|minutes?) ago\.|Last synced just now\./);

  const empty = await connect(await tempDir());
  for (const [name, args] of [["today", {}], ["signal", { signal: "sleep" }], ["progress", {}]] as const) {
    const r = await empty.text(name, args);
    assert.equal(r.isError, false);
    assert.match(r.text, /not signed in to Garmin yet\. Ask the user to run `npx getido-mcp login` in a terminal, then call sync\./, name);
  }
});

test("sync through the tool: signed out is an error that names the fix; signed in fetches the days", async () => {
  const dir = await tempDir();
  const g = garminFetch();
  const { rt, text } = await connect(dir, { fetch: g.fetch }, g.clock);
  const refused = await text("sync");
  assert.equal(refused.isError, true);
  assert.match(refused.text, /Your Garmin sign-in has ended\. Sign in again\. Ask the user to run `npx getido-mcp login`/);

  await rt.auth.login({ username: USERNAME, password: PASSWORD });
  const ok = await text("sync");
  assert.equal(ok.isError, false);
  assert.match(ok.text, /^Synced\. 90 days held up to 2026-12-27\./);
  const today = (await text("today")).text;
  assert.match(today, /^iDo reading for Sun 27 Dec/);
});
