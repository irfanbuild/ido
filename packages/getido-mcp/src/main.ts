// The commands. `run` takes its terminal, runtime and server wiring as arguments, so tests drive the real code
// with fakes. cli.ts is the one file that touches process.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { Readable, Writable } from "node:stream";
import { createPrompter, type PromptInput } from "../../../scripts/prompt.ts";
import { HELP, parseArgs } from "./args.ts";
import { DEFAULT_PORT, startDashboard, type Dashboard } from "./dashboard.ts";
import { runLogin } from "./login.ts";
import type { Runtime } from "./runtime.ts";
import { createServer } from "./server.ts";
import { createSyncer } from "./syncer.ts";
import { VERSION } from "./version.ts";
import { statusText } from "./views.ts";

export interface Io {
  stdin: Readable & PromptInput;
  stdout: Writable;
  stderr: Writable;
  runtime(): Promise<Runtime>;
  webDir: string;
  openBrowser(url: string): void;
  // Resolves when the process is asked to stop (Ctrl-C), for the dashboard command.
  stopped: Promise<void>;
  upstream?: (r: Request) => Promise<Response>;
}

export async function run(argv: string[], io: Io): Promise<number> {
  const command = parseArgs(argv);
  const out = (s: string): void => void io.stdout.write(`${s}\n`);
  const err = (s: string): void => void io.stderr.write(`${s}\n`);

  switch (command.cmd) {
    case "help": out(HELP); return 0;
    case "version": out(VERSION); return 0;
    case "error": err(command.message); return 2;

    case "serve": {
      // Started by a person in a terminal: say what this is instead of waiting on a protocol that never comes.
      if (io.stdin.isTTY) { err(`${HELP}\n\nThis is an MCP server: your assistant starts it. Run it from there (see "Add it to your assistant").`); return 2; }
      const rt = await io.runtime();
      const syncer = createSyncer(rt);
      const server = createServer({ rt, syncer });
      const transport = new StdioServerTransport(io.stdin, io.stdout);
      let dashboard: Dashboard | undefined;
      if (command.dashboard) {
        try {
          dashboard = await startDashboard({ port: command.port ?? DEFAULT_PORT, webDir: io.webDir, ...(io.upstream ? { upstream: io.upstream } : {}) });
          err(`iDo dashboard: ${dashboard.url}/?browser`);
        } catch (e) {
          err(`The dashboard did not start (${e instanceof Error ? e.message : "error"}). The MCP server is running without it.`);
        }
      }
      const closed = new Promise<void>((resolve) => { transport.onclose = resolve; });
      await server.connect(transport);
      await Promise.race([closed, io.stopped]);
      await rt.cache.flush().catch(() => undefined);
      await dashboard?.close();
      return 0;
    }

    case "login": {
      const rt = await io.runtime();
      const { ask } = createPrompter(io.stdin, io.stdout);
      return runLogin(rt, { ask, say: out }, createSyncer(rt), { key: command.key, sync: command.sync });
    }

    case "sync": {
      const rt = await io.runtime();
      const syncer = createSyncer(rt);
      if (!(await rt.auth.peek())) { err("Not signed in. Run `getido-mcp login` first."); return 1; }
      out("Fetching new days from Garmin. The first sync takes a few minutes.");
      const outcome = await syncer.start();
      if (!outcome.ok) { err(`The sync did not finish. ${outcome.message}${outcome.signedOut ? " Run `getido-mcp login`." : ""}`); return 1; }
      const counts = await rt.cache.counts();
      out(`Done: ${counts.days} days${counts.last ? ` up to ${counts.last}` : ""}.`);
      return 0;
    }

    case "status": {
      const rt = await io.runtime();
      const counts = await rt.cache.counts();
      const last = await rt.cache.getLastSync();
      const syncer = createSyncer(rt);
      out(statusText({ signedIn: await rt.auth.peek(), days: counts.days, first: counts.first, last: counts.last, strengthSessions: counts.strengthSessions, lastSyncAt: last.lastSyncAt, lastSyncedDate: last.lastSyncedDate, sync: await syncer.progress(), configDir: rt.dir }, rt.now()));
      return 0;
    }

    case "logout": {
      const rt = await io.runtime();
      let busy = false;
      try { busy = (await rt.logout()).lockBusy; } catch { err("Could not remove everything. Delete the folder by hand: " + rt.dir); return 1; }
      out(`Signed out. The saved sign-in and the saved data in ${rt.dir} are deleted.`);
      if (busy) out("A token refresh in another process did not finish in time, so everything was deleted without waiting for it. If a file reappears, run logout again.");
      out("Garmin's own session is not ended by this. To revoke access, change your Garmin password or remove the connection in Garmin Connect. (The dashboard keeps its own data in your browser; clear it there.)");
      return 0;
    }

    case "dashboard": {
      let dashboard: Dashboard;
      try {
        dashboard = await startDashboard({ port: command.port ?? DEFAULT_PORT, webDir: io.webDir, ...(io.upstream ? { upstream: io.upstream } : {}) });
      } catch (e) {
        const busy = e instanceof Error && (e as NodeJS.ErrnoException).code === "EADDRINUSE";
        err(busy ? `Port ${command.port ?? DEFAULT_PORT} is in use. Pick another with --port.` : `The dashboard did not start: ${e instanceof Error ? e.message : "error"}`);
        return 1;
      }
      const url = `${dashboard.url}/?browser`;
      out(`iDo dashboard: ${url}`);
      out("It runs on this computer only, and Garmin sign-in from it comes from your own address. It keeps its own sign-in and data in your browser, separate from the assistant's (see the README). Press Ctrl-C to stop.");
      if (command.open) io.openBrowser(url);
      await io.stopped;
      await dashboard.close();
      return 0;
    }
  }
}
