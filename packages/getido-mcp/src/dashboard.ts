// The local dashboard: the app's web build (bundled into this package) served on 127.0.0.1, with the Garmin
// relay (src/relay/handler.ts, unchanged) under /relay on the same address. A browser cannot call Garmin; this
// relay can, and it runs on the user's own machine, so a sign-in in the dashboard comes from their own address.
//
// Loopback only. Every request must carry a Host of this server's own address (so a page on another site
// cannot reach it through DNS rebinding), and the relay only answers this server's own origin.
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { handle } from "../../../src/relay/handler.ts";

// The address the web build was made with (scripts/build.mjs). The server rewrites it to the real one, so a
// different --port needs no new build.
export const BUILT_HOST = "127.0.0.1:47821";
export const DEFAULT_PORT = 47821;
export const RELAY_PREFIX = "/relay";
const MAX_BODY = 1024 * 1024;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webp": "image/webp", ".ttf": "font/ttf", ".otf": "font/otf",
  ".woff": "font/woff", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".map": "application/json", ".txt": "text/plain; charset=utf-8",
};
const REWRITE = new Set([".html", ".js", ".json", ".webmanifest"]);

// The page's own policy: nothing leaves the page but calls to this server (the relay is one of them).
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
export const RELAY_CSP = "sandbox; default-src 'none'";
const SECURITY = { "content-security-policy": CSP, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-cache", "cross-origin-resource-policy": "same-origin" };

export interface DashboardOptions {
  port?: number; // 0 picks a free one (tests)
  webDir: string;
  upstream?: (req: Request) => Promise<Response>; // Garmin, unless a test passes a fake
}
export interface Dashboard { url: string; port: number; host: string; close(): Promise<void> }

export const hostOk = (host: string | undefined, port: number): boolean => host === `127.0.0.1:${port}` || host === `localhost:${port}`;

// Reads the request body up to MAX_BODY. Past that the 413 is sent first, while the rest is drained (not buffered):
// returning from inside the read loop would destroy the socket before the reply got out.
async function readBody(req: IncomingMessage, res: ServerResponse): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  let refused = false;
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > MAX_BODY) refuse();
  function refuse(): void {
    refused = true;
    chunks.length = 0;
    res.writeHead(413, { "content-type": "text/plain; charset=utf-8", connection: "close", ...SECURITY });
    res.end("request too large");
  }
  let drained = 0;
  for await (const chunk of req) {
    if (refused) {
      drained += (chunk as Buffer).length;
      if (drained > 8 * MAX_BODY) { req.destroy(); break; } // a sender that never stops is cut off
      continue;
    }
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) { refuse(); continue; }
    chunks.push(chunk as Buffer);
  }
  return refused ? null : Buffer.concat(chunks);
}

function deny(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8", ...SECURITY });
  res.end(text);
}

export async function startDashboard(options: DashboardOptions): Promise<Dashboard> {
  const root = resolve(options.webDir); // no trailing separator
  let port = options.port ?? DEFAULT_PORT;
  let origin = "";

  async function relay(req: IncomingMessage, res: ServerResponse, rest: string): Promise<void> {
    const body = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" ? undefined : await readBody(req, res);
    if (body === null) return; // the 413 is already sent
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      for (const v of Array.isArray(value) ? value : [value]) headers.append(name, v);
    }
    // A browser leaves Origin off a same-origin GET. The relay wants one on every call, so a call the browser itself
    // marks same-origin gets this server's own; any other missing Origin stays missing and is refused.
    if (!headers.has("origin") && headers.get("sec-fetch-site") === "same-origin") headers.set("origin", origin);
    const request = new Request(`${origin}${rest}`, { method: req.method ?? "GET", headers, ...(body && body.length > 0 ? { body: new Uint8Array(body) } : {}) });
    const reply = await handle(request, { ALLOWED_ORIGINS: origin }, options.upstream ?? ((r) => fetch(r)));
    const out: Record<string, string> = {};
    reply.headers.forEach((v, k) => { out[k] = v; });
    // Whatever Garmin sent back is data for the app's code, never a page: if it were opened as one it could not run.
    res.writeHead(reply.status, { ...out, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": RELAY_CSP, "cross-origin-resource-policy": "same-origin" });
    res.end(Buffer.from(await reply.arrayBuffer()));
  }

  async function file(res: ServerResponse, path: string, head: boolean): Promise<boolean> {
    const full = normalize(join(root, path));
    if (full !== root && !full.startsWith(root + sep)) return false; // never outside the web folder
    try {
      if (!(await stat(full)).isFile()) return false;
      const ext = extname(full).toLowerCase();
      let body: Buffer | string = await readFile(full);
      if (REWRITE.has(ext) && port !== DEFAULT_PORT) body = body.toString("utf8").replaceAll(BUILT_HOST, `127.0.0.1:${port}`);
      res.writeHead(200, { "content-type": TYPES[ext] ?? "application/octet-stream", ...SECURITY });
      res.end(head ? undefined : body);
      return true;
    } catch {
      return false;
    }
  }

  const server: Server = createHttpServer((req, res) => {
    void (async () => {
      try {
        if (!hostOk(req.headers.host, port)) return deny(res, 421, "wrong host");
        // localhost and 127.0.0.1 are different origins; the web build's relay address is 127.0.0.1.
        if (req.headers.host?.startsWith("localhost:")) { res.writeHead(307, { location: `${origin}${req.url ?? "/"}` }); res.end(); return; }
        const url = new URL(req.url ?? "/", origin);
        if (url.pathname === RELAY_PREFIX || url.pathname.startsWith(`${RELAY_PREFIX}/`)) {
          return await relay(req, res, url.pathname.slice(RELAY_PREFIX.length) + url.search);
        }
        if (req.method !== "GET" && req.method !== "HEAD") return deny(res, 405, "method not allowed");
        let path: string;
        try { path = decodeURIComponent(url.pathname); } catch { return deny(res, 400, "bad path"); }
        if (path.includes("\0")) return deny(res, 400, "bad path");
        const head = req.method === "HEAD";
        if (path !== "/" && (await file(res, path, head))) return;
        // A path with a file extension that is not here is a missing file; anything else is a page of the app.
        if (path !== "/" && extname(path) !== "") return deny(res, 404, "not found");
        if (!(await file(res, "index.html", head))) return deny(res, 503, "The dashboard files are missing from this install. Reinstall getido-mcp.");
      } catch {
        if (!res.headersSent) deny(res, 500, "error");
        else res.end();
      }
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      port = (server.address() as AddressInfo).port;
      origin = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
  return {
    url: origin, port, host: (server.address() as AddressInfo).address,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
}
