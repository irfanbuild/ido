// The command line: `getido-mcp [command] [flags]`. No command means "run the MCP server on stdio", which is what
// `claude mcp add ido -- npx -y getido-mcp` starts.
export type Command =
  | { cmd: "serve"; dashboard: boolean; port?: number }
  | { cmd: "login"; key: boolean; sync: boolean }
  | { cmd: "logout" }
  | { cmd: "sync" }
  | { cmd: "status" }
  | { cmd: "dashboard"; port?: number; open: boolean }
  | { cmd: "help" }
  | { cmd: "version" }
  | { cmd: "error"; message: string };

const COMMANDS = ["serve", "login", "logout", "sync", "status", "dashboard"] as const;

function takePort(args: string[], i: number): { port: number } | { error: string } {
  const raw = args[i + 1];
  const port = Number(raw);
  if (raw === undefined || !/^\d+$/.test(raw) || port < 1 || port > 65535) return { error: "--port needs a number from 1 to 65535." };
  return { port };
}

export function parseArgs(argv: string[]): Command {
  const args = [...argv];
  if (args.length === 0) return { cmd: "serve", dashboard: false };
  if (args.includes("--help") || args.includes("-h") || args[0] === "help") return { cmd: "help" };
  if (args.includes("--version") || args.includes("-v")) return { cmd: "version" };
  // A bare flag is `serve` with that flag: `npx getido-mcp --dashboard`.
  const first = args[0]!;
  const cmd = first.startsWith("-") ? "serve" : first;
  const rest = first.startsWith("-") ? args : args.slice(1);
  if (!(COMMANDS as readonly string[]).includes(cmd)) return { cmd: "error", message: `Unknown command "${first}". Run getido-mcp --help.` };

  let dashboard = false, key = false, sync = true, open = true;
  let port: number | undefined;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === "--port") {
      const p = takePort(rest, i);
      if ("error" in p) return { cmd: "error", message: p.error };
      port = p.port; i++;
    } else if (a === "--dashboard" && cmd === "serve") dashboard = true;
    else if (a === "--key" && cmd === "login") key = true;
    else if (a === "--no-sync" && cmd === "login") sync = false;
    else if (a === "--no-open" && cmd === "dashboard") open = false;
    else return { cmd: "error", message: `Unknown option "${a}" for ${cmd}. Run getido-mcp --help.` };
  }
  if (port !== undefined && cmd !== "serve" && cmd !== "dashboard") return { cmd: "error", message: `--port is for dashboard.` };
  if (port !== undefined && cmd === "serve" && !dashboard) return { cmd: "error", message: "--port needs --dashboard." };
  switch (cmd) {
    case "serve": return { cmd: "serve", dashboard, ...(port !== undefined ? { port } : {}) };
    case "login": return { cmd: "login", key, sync };
    case "dashboard": return { cmd: "dashboard", open, ...(port !== undefined ? { port } : {}) };
    default: return { cmd } as Command;
  }
}

export const HELP = `getido-mcp: iDo for your AI assistant. Your Garmin data, interpreted, on your own machine.

Usage
  getido-mcp                      run the MCP server on stdio (what your assistant starts)
  getido-mcp --dashboard          the same, plus the local dashboard
  getido-mcp login [--key]        sign in to Garmin from this computer (--key: a Personal API key)
  getido-mcp sync                 fetch new days from Garmin now
  getido-mcp status               who is signed in and how fresh the data is
  getido-mcp dashboard [--port N] [--no-open]
                                  the iDo web app at http://127.0.0.1:47821
  getido-mcp logout               delete the saved sign-in and the saved data
  getido-mcp --help | --version

Add it to your assistant
  claude mcp add ido -- npx -y getido-mcp@0
  codex mcp add ido -- npx -y getido-mcp@0
(@0 keeps you on version 0.x: no surprise major upgrade.)

Files live in ~/.config/getido (%APPDATA%\\getido on Windows): tokens.json and cache.json. On macOS and
Linux only you can read them; on Windows they follow your user profile's permissions.
Set IDO_CONFIG_DIR to use another folder.`;
