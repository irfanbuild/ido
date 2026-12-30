import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

// public/sw.js runs here against stubbed caches and fetch: what it stores, and what it never touches.
const source = readFileSync(join(__dirname, "../../../public/sw.js"), "utf8");
const ORIGIN = "https://getido.app";
type Handler = (event: unknown) => void;

function worker(answer: (url: string) => Response) {
  const store = new Map<string, Response>();
  const handlers = new Map<string, Handler>();
  const fetched: string[] = [];
  const keyOf = (r: string | Request): string => new URL(typeof r === "string" ? r : r.url, ORIGIN).pathname;
  const cache = {
    put: async (r: string | Request, res: Response) => { store.set(keyOf(r), res); },
    match: async (r: string | Request) => store.get(keyOf(r))?.clone(),
    keys: async () => [...store.keys()].map((k) => new Request(ORIGIN + k)),
    delete: async (r: string | Request) => store.delete(keyOf(r)),
  };
  const caches = { open: async () => cache, match: cache.match, keys: async () => ["ido-shell-v1"], delete: async () => true };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Handler) => { handlers.set(type, fn); },
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  };
  const fetch = async (r: string | Request) => {
    const url = new URL(typeof r === "string" ? r : r.url, ORIGIN).href;
    fetched.push(url);
    return answer(url);
  };
  runInNewContext(source, { self, caches, fetch, Response, Request, URL, Set, Promise, Error });
  const request = async (url: string, init: RequestInit & { mode?: string } = {}) => {
    let responded: Promise<Response> | undefined;
    const waits: Promise<unknown>[] = [];
    const { mode, ...rest } = init;
    const req = new Request(new URL(url, ORIGIN).href, rest);
    if (mode === "navigate") Object.defineProperty(req, "mode", { value: "navigate" });
    handlers.get("fetch")!({ request: req, respondWith: (p: Promise<Response>) => { responded = p; }, waitUntil: (p: Promise<unknown>) => { waits.push(p); } });
    const res = responded ? await responded : undefined;
    await Promise.all(waits);
    return res;
  };
  return { store, fetched, request, handlers };
}
const js = (body = "x") => new Response(body, { status: 200, headers: { "content-type": "application/javascript" } });
const html = (body = "<html></html>") => new Response(body, { status: 200, headers: { "content-type": "text/html" } });

it("caches a hashed script once and serves it from the cache after", async () => {
  const w = worker(() => js());
  expect((await w.request("/_expo/static/js/web/entry-a.js"))!.status).toBe(200);
  expect(w.store.has("/_expo/static/js/web/entry-a.js")).toBe(true);
  await w.request("/_expo/static/js/web/entry-a.js");
  expect(w.fetched).toHaveLength(1);
});

it("never stores the app page under a build file's name, and answers 404 instead", async () => {
  const w = worker(() => html());
  const res = await w.request("/_expo/static/js/web/entry-gone.js");
  expect(res!.status).toBe(404);
  expect(w.store.size).toBe(0);
  await w.request("/assets/font-gone.ttf");
  expect(w.store.size).toBe(0);
});

it("leaves other origins, non-GET requests and ranges to the browser", async () => {
  const w = worker(() => js());
  expect(await w.request("https://ido-garmin-relay.irfan-chohdry.workers.dev/x")).toBeUndefined();
  expect(await w.request("/_expo/static/js/web/a.js", { method: "POST", body: "k" })).toBeUndefined();
  expect(await w.request("/_expo/static/js/web/a.js", { headers: { range: "bytes=0-1" } })).toBeUndefined();
  expect(await w.request("/sw.js")).toBeUndefined();
  expect(w.fetched).toHaveLength(0);
});

it("on a new build drops the old scripts but keeps fonts and images", async () => {
  let page = '<script src="/_expo/static/js/web/entry-a.js"></script>';
  const w = worker((url) => (new URL(url).pathname === "/" ? html(page) : js()));
  await w.request("/", { mode: "navigate" });
  await w.request("/assets/font-1.ttf");
  expect([...w.store.keys()].sort()).toEqual(["/", "/_expo/static/js/web/entry-a.js", "/assets/font-1.ttf"]);
  page = '<script src="/_expo/static/js/web/entry-b.js"></script>';
  await w.request("/", { mode: "navigate" });
  expect([...w.store.keys()].sort()).toEqual(["/", "/_expo/static/js/web/entry-b.js", "/assets/font-1.ttf"]);
});

const SHELL_PAGE = '<p>shell</p><script src="/_expo/static/js/web/entry-a.js"></script>';
it("opens the cached shell when offline", async () => {
  let online = true;
  const w = worker((url) => { if (!online) throw new TypeError("offline"); return new URL(url).pathname === "/" ? html(SHELL_PAGE) : js(); });
  await w.request("/", { mode: "navigate" });
  online = false;
  const res = await w.request("/badges", { mode: "navigate" });
  expect(await res!.text()).toBe(SHELL_PAGE);
});

it("never stores the landing page, or any page without the app's entry script, as the shell", async () => {
  const app = '<script src="/_expo/static/js/web/entry-a.js"></script>';
  const w = worker((url) => {
    const path = new URL(url).pathname;
    if (path === "/") return html(app);
    // A landing that even names a script like the app's must still never become the shell.
    if (path.startsWith("/landing")) return html('<p>landing</p><script src="/_expo/static/js/web/entry-z.js"></script>');
    if (path === "/other") return html("<p>no entry</p>");
    return js();
  });
  await w.request("/", { mode: "navigate" });
  await w.request("/landing/", { mode: "navigate" });
  await w.request("/other", { mode: "navigate" });
  expect(await w.store.get("/")!.clone().text()).toBe(app);
  expect(w.store.has("/_expo/static/js/web/entry-a.js")).toBe(true);
  expect(w.store.has("/landing/")).toBe(false);
});

it("network down at the landing, goes to the sign-in at /?browser (never back to the landing) instead of serving the shell at /landing/", async () => {
  let online = true;
  const w = worker((url) => { if (!online) throw new TypeError("offline"); return new URL(url).pathname === "/" ? html(SHELL_PAGE) : js(); });
  await w.request("/", { mode: "navigate" });
  online = false;
  const res = await w.request("/landing/", { mode: "navigate" });
  expect(res!.status).toBe(302);
  expect(res!.headers.get("location")).toBe("https://getido.app/?browser");
});
