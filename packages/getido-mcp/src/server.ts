// The MCP server: five small tools over the local cache. Reads never touch Garmin; only `sync` does.
// The low-level Server class is used so the tools' input schemas are plain JSON Schema and the package
// needs no schema library of its own.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { describeError } from "../../../src/screens/login/messages.ts";
import type { Runtime } from "./runtime.ts";
import type { Syncer } from "./syncer.ts";
import { VERSION } from "./version.ts";
import { age, load, PERIOD_NAMES, progressText, SIGNAL_NAMES, signalText, statusText, todayText, type Filling, type PeriodName, type SignalName } from "./views.ts";

export const SYNC_WAIT_MS = 25_000; // `sync` answers within this; a longer first sync carries on in the background

export const INSTRUCTIONS = [
  "iDo reads the user's Garmin data for them: not raw numbers, but a verdict for today, each signal against the user's own usual range, what it came with, and strength progress.",
  "Start with `today`. Use `signal` to go deeper on one metric over a day, week, 4 weeks or 3 months, and `progress` for strength.",
  "Everything is read from a local cache. Call `sync` for the newest days (the first one fetches 90 days and takes a few minutes); `status` says whether the user is signed in and how fresh the data is.",
  "Report what iDo says in its own words. It is not medical advice.",
].join(" ");

export const TOOLS = [
  {
    name: "today",
    title: "Today's reading",
    description: "iDo's reading of today: the verdict (all clear, mostly steady or recovery low), each signal (HRV, resting heart rate, sleep, Body Battery, stress) against the user's own usual range, what came with it (sleep score, steps, Training Readiness, activities) and Today's Focus. Read from the local cache; call sync first if it is stale.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "signal",
    title: "One signal over time",
    description: "One metric against the user's own usual range: its value, how far it sits from the typical range, the average for the period and what changed against the period before, day by day (week) or week by week (4 weeks, 3 months), and what it came with (patterns in their own history).",
    inputSchema: {
      type: "object",
      properties: {
        signal: { type: "string", enum: [...SIGNAL_NAMES], description: "Which metric." },
        period: { type: "string", enum: [...PERIOD_NAMES], description: "day, week (default), 4_weeks or 3_months." },
        date: { type: "string", description: "With period day: a date, YYYY-MM-DD, within the last 90 days. Default: the latest day." },
      },
      required: ["signal"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "progress",
    title: "Strength progress",
    description: "Strength progress from the user's logged workouts: whether weekly volume is up, steady or down, each lift's best working set and trend (PRs), the weekly streak and badges. Needs the Garmin sign-in (a Personal API key has no strength sets).",
    inputSchema: {
      type: "object",
      properties: { range: { type: "string", enum: ["month", "quarter"], description: "month is the last 30 days (default), quarter the last 90." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "sync",
    title: "Fetch new days from Garmin",
    description: "Fetch new days from Garmin into the local cache. The first sync fetches 90 days at Garmin's pace and takes a few minutes: this call waits up to 25 seconds, then it carries on in the background (check status). Later syncs take seconds. Talks to Garmin only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "status",
    title: "Sign-in and data status",
    description: "Whether the user is signed in to Garmin, how many days are held, when the last sync was and whether one is running.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const say = (text: string, isError = false): Result => ({ content: [{ type: "text", text }], ...(isError ? { isError } : {}) });

export interface ServerDeps { rt: Runtime; syncer: Syncer }

export function createServer({ rt, syncer }: ServerDeps): Server {
  const server = new Server({ name: "getido-mcp", version: VERSION }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS.map((t) => ({ ...t })) }));

  const filling = async (daysHeld: number): Promise<Filling | undefined> => {
    const p = await syncer.progress();
    return daysHeld > 0 && p.done < p.total ? { done: p.done, total: p.total } : undefined;
  };
  const empty = async (): Promise<string | null> => { await rt.cache.refresh(); return (await rt.cache.counts()).days === 0 ? await emptyText() : null; };
  const emptyText = async (): Promise<string> => {
    const p = await syncer.progress();
    if (p.running) return `iDo is fetching your first days from Garmin (${p.done} of ${p.total}). Try again in a minute.`;
    return (await rt.auth.peek()) ? "iDo has no days yet. Call sync to fetch them." : "iDo is not signed in to Garmin yet. Ask the user to run `npx getido-mcp login` in a terminal, then call sync.";
  };

  server.setRequestHandler(CallToolRequestSchema, async (req): Promise<Result> => {
    const { name } = req.params;
    const args = (req.params.arguments ?? {}) as Record<string, unknown>;
    try {
      switch (name) {
        case "today": {
          const none = await empty();
          if (none) return say(none);
          const data = await load(rt.cache);
          return say(todayText(data, rt.now(), await filling(data.summaries.length)));
        }
        case "signal": {
          const signal = args.signal;
          const period = args.period ?? "week";
          const date = args.date;
          if (!SIGNAL_NAMES.includes(signal as SignalName)) return say(`signal must be one of: ${SIGNAL_NAMES.join(", ")}.`, true);
          if (!PERIOD_NAMES.includes(period as PeriodName)) return say(`period must be one of: ${PERIOD_NAMES.join(", ")}.`, true);
          if (date !== undefined && (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))) return say("date must look like 2026-12-27.", true);
          const none = await empty();
          if (none) return say(none);
          const data = await load(rt.cache);
          return say(signalText(data, rt.now(), signal as SignalName, period as PeriodName, date as string | undefined, await filling(data.summaries.length)));
        }
        case "progress": {
          const range = args.range ?? "month";
          if (range !== "month" && range !== "quarter") return say("range must be month or quarter.", true);
          const none = await empty();
          if (none) return say(none);
          const data = await load(rt.cache);
          const who = await rt.auth.peek();
          const wait = await filling(data.summaries.length);
          return say(progressText(data, rt.now(), range, { ...(who ? { method: who.method } : {}), ...(wait ? { filling: wait } : {}) }));
        }
        case "sync": {
          const outcome = await syncer.startAndWait(SYNC_WAIT_MS);
          const p = await syncer.progress();
          if (outcome === null) return say(`Sync started and still running: ${p.done} of ${p.total} days of the first sync are in. It carries on in the background; call status or today in a minute.`);
          if (!outcome.ok && outcome.busy) return say(outcome.message);
          if (!outcome.ok) return say(`${outcome.message}${outcome.signedOut || !(await rt.auth.peek()) ? " Ask the user to run `npx getido-mcp login` in a terminal." : ""}`, true);
          const counts = await rt.cache.counts();
          return say(`Synced. ${counts.days} days held${counts.last ? ` up to ${counts.last}` : ""}. ${age((await rt.cache.getLastSync()).lastSyncAt, rt.now())}`);
        }
        case "status": {
          await rt.cache.refresh();
          const who = await rt.auth.peek();
          const counts = await rt.cache.counts();
          const last = await rt.cache.getLastSync();
          return say(statusText({ signedIn: who, days: counts.days, first: counts.first, last: counts.last, strengthSessions: counts.strengthSessions, lastSyncAt: last.lastSyncAt, lastSyncedDate: last.lastSyncedDate, sync: await syncer.progress() }, rt.now()));
        }
        default:
          return say(`Unknown tool ${String(name)}.`, true);
      }
    } catch (e) {
      // Never the error's own text: a JSON error can quote Garmin's reply and a file error a path. The app's words for
      // the typed sign-in errors, one generic line for anything else.
      return say(`iDo could not do that. ${describeError(e)}`, true);
    }
  });
  return server;
}
