import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

// public/browser-param.js runs in the page head, before the bundle: expo-router reads the address as it starts and
// writes it back once mounted, so "?browser" has to be out of the address bar before that. Here it runs against a fake
// window.
const root = join(__dirname, "../../..");
const script = readFileSync(join(root, "public/browser-param.js"), "utf8");

function run(search: string, hash = "", opts: { throws?: boolean; storageThrows?: boolean } = {}) {
  const calls: unknown[][] = [];
  const stored: Record<string, string> = {};
  const window: Record<string, unknown> = {
    location: { search, pathname: "/", hash },
    history: { state: { id: 1 }, replaceState: (...a: unknown[]) => { if (opts.throws === true) throw new Error("blocked"); calls.push(a); } },
    sessionStorage: { setItem: (k: string, v: string) => { if (opts.storageThrows === true) throw new Error("blocked"); stored[k] = v; } },
  };
  runInNewContext(script, { window, URLSearchParams });
  return { calls, flag: window.__idoBrowserParam, app: window.__idoAppLaunch, stored };
}

describe("the head script that takes ?browser out of the address", () => {
  it("strips it, keeps the history state, and leaves the flag the gate reads", () => {
    const r = run("?browser");
    expect(r.calls).toEqual([[{ id: 1 }, "", "/"]]);
    expect(r.flag).toBe(true);
  });

  it("keeps other parameters and the hash", () => {
    expect(run("?a=1&browser&b=2", "#x").calls).toEqual([[{ id: 1 }, "", "/?a=1&b=2#x"]]);
  });

  it("does nothing without the parameter", () => {
    const r = run("?a=1", "#x");
    expect(r.calls).toEqual([]);
    expect(r.flag).toBeUndefined();
  });

  it("takes ?app (the manifest's start_url) out too, flags the app launch and keeps it for the browser session", () => {
    const r = run("?app");
    expect(r.calls).toEqual([[{ id: 1 }, "", "/"]]);
    expect(r.app).toBe(true);
    expect(r.flag).toBeUndefined();
    expect(r.stored).toEqual({ "ido.appLaunch": "1" });
  });

  it("still flags the app launch for this page load when session storage is blocked", () => {
    const r = run("?app", "", { storageThrows: true });
    expect(r.app).toBe(true);
    expect(r.calls).toEqual([[{ id: 1 }, "", "/"]]);
  });

  it("the manifest opens the app at /?app, and the names match the app's", () => {
    const manifest = JSON.parse(readFileSync(join(root, "public/manifest.webmanifest"), "utf8")) as { start_url: string; scope: string; id: string };
    expect(manifest.start_url).toBe("/?app");
    expect(manifest.id).toBe("/"); // unchanged, so existing installs stay the same app
    expect(manifest.scope).toBe("/");
    const names = readFileSync(join(root, "src/screens/landing/browser.ts"), "utf8");
    expect(names).toContain('APP_PARAM = "app"');
    expect(names).toContain('APP_KEY = "ido.appLaunch"');
    expect(names).toContain("__idoAppLaunch");
    expect(script).toContain('p.has("app")');
    expect(script).toContain('"ido.appLaunch"');
  });

  it("never throws, and sets no flag when the address cannot be changed", () => {
    expect(run("?browser", "", { throws: true }).flag).toBeUndefined();
  });

  it("uses the name the app uses, and the page loads it in the head before the bundle", () => {
    const names = readFileSync(join(root, "src/screens/landing/browser.ts"), "utf8");
    expect(names).toContain('BROWSER_PARAM = "browser"');
    expect(script).toContain('p.has("browser")');
    expect(names).toContain("__idoBrowserParam");
    const html = readFileSync(join(root, "public/index.html"), "utf8");
    const tag = html.indexOf('<script src="/browser-param.js"></script>');
    expect(tag).toBeGreaterThan(-1);
    expect(tag).toBeLessThan(html.indexOf("</head>"));
  });
});
