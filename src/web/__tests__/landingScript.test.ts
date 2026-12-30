import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

// public/landing/landing.js, the static landing page's script, against a fake window: the installed app never stays
// on the landing, whether it opens there or the browser moves the landing tab into the app window after an install.
const script = readFileSync(join(__dirname, "../../../public/landing/landing.js"), "utf8");
const early = readFileSync(join(__dirname, "../../../public/landing/early.js"), "utf8");

function load(o: { mode?: string; pathname?: string; iosStandalone?: boolean; ua?: string; promptBeforeScript?: boolean; accept?: boolean } = {}) {
  const replaced: string[] = [];
  const changeListeners = new Map<string, (e: { matches: boolean }) => void>();
  const location = { pathname: o.pathname ?? "/landing/", replace: (u: string) => { replaced.push(u); } };
  const winListeners = new Map<string, ((e: unknown) => void)[]>();
  const window: Record<string, unknown> = {
    matchMedia: (q: string) => ({
      matches: o.mode !== undefined && q === `(display-mode: ${o.mode})`,
      addEventListener: (_t: string, fn: (e: { matches: boolean }) => void) => { changeListeners.set(q, fn); },
    }),
    addEventListener: (type: string, fn: (e: unknown) => void) => { winListeners.set(type, [...(winListeners.get(type) ?? []), fn]); },
  };
  const docListeners = new Map<string, (e: unknown) => void>();
  const parts: Record<string, { hidden: boolean }> = { "[data-nohint]": { hidden: true }, "[data-hint-android]": { hidden: false }, "[data-hint-desktop]": { hidden: false } };
  const hint = { ...parts["[data-nohint]"], querySelector: (s: string) => parts[s] ?? null };
  const scrolled: string[] = [];
  const done = { hidden: true, textContent: "" };
  type El = { attrs: Record<string, string>; textContent: string; classList: { contains(c: string): boolean }; parentNode: { replaceChild(n: unknown, o: unknown): void } | null; removeAttribute(a: string): void; setAttribute(a: string, v: string): void };
  const replacedWith: unknown[] = [];
  const button = (cls: string): El => {
    const el: El = { attrs: { "data-install": "" }, textContent: "Install iDo", classList: { contains: (c) => cls.split(" ").includes(c) },
      parentNode: { replaceChild: (n) => { replacedWith.push(n); } }, removeAttribute: (a) => { delete el.attrs[a]; }, setAttribute: (a, v) => { el.attrs[a] = v; } };
    return el;
  };
  const buttons = [button("btn ink sm"), button("btn go"), button("btn go"), button("btn go")]; // as on the page: one in the top bar, three big
  const document = {
    addEventListener: (type: string, fn: (e: unknown) => void) => { docListeners.set(type, fn); },
    querySelector: (s: string) => (s === "[data-nohint]" ? hint : null),
    querySelectorAll: (s: string) => (s === "[data-done]" ? [done] : s === "[data-install]" ? buttons : []),
    getElementById: (id: string) => { scrolled.push(id); return null; },
    createElement: () => ({ className: "", textContent: "", setAttribute() {} }),
  };
  const fire = (type: string, e: unknown) => { for (const fn of winListeners.get(type) ?? []) fn(e); };
  const prompt = { preventDefault: jest.fn(), prompt: jest.fn(), userChoice: o.accept === true ? Promise.resolve({ outcome: "accepted" }) : new Promise(() => undefined) };
  const ctx = { window, document, location, setTimeout };
  const navigator = { userAgent: o.ua ?? "Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile", platform: "Linux armv8l", maxTouchPoints: 5, ...(o.iosStandalone === true ? { standalone: true } : {}) };
  Object.assign(ctx, { navigator });
  runInNewContext(early, ctx);
  if (o.promptBeforeScript === true) fire("beforeinstallprompt", prompt);
  runInNewContext(script, ctx);
  const click = () => docListeners.get("click")?.({ target: { closest: () => ({}) }, preventDefault: () => undefined });
  const change = (mode: string, matches = true) => changeListeners.get(`(display-mode: ${mode})`)?.({ matches });
  return { replaced, change, location, prompt, click, hint, parts, fire, scrolled, done, buttons, replacedWith };
}

describe("the landing page script and the installed app", () => {
  it("opened in an installed display mode, it goes to the app at /?app", () => {
    for (const mode of ["standalone", "minimal-ui", "window-controls-overlay"]) expect(load({ mode }).replaced).toEqual(["/?app"]);
    expect(load({ mode: "fullscreen" }).replaced).toEqual([]); // a browser tab under F11 is not the app
    expect(load({ iosStandalone: true }).replaced).toEqual(["/?app"]);
  });

  it("in a browser tab it stays, until the tab becomes the app window after an install", () => {
    const page = load();
    expect(page.replaced).toEqual([]);
    page.change("standalone", false);
    expect(page.replaced).toEqual([]);
    page.change("standalone");
    expect(page.replaced).toEqual(["/?app"]);
  });

  it("never redirects away from a path that is not the landing (no loop with the app)", () => {
    expect(load({ mode: "standalone", pathname: "/" }).replaced).toEqual([]);
    const page = load({ pathname: "/" });
    page.change("minimal-ui");
    expect(page.replaced).toEqual([]);
  });
});

describe("the landing page's Install buttons", () => {
  it("keep an install prompt that Chrome fired before the deferred script ran", () => {
    const page = load({ promptBeforeScript: true });
    expect(page.prompt.preventDefault).toHaveBeenCalled();
    page.click();
    expect(page.prompt.prompt).toHaveBeenCalledTimes(1);
  });

  it("with no prompt, show the menu steps for Android only on Android, the address-bar steps only on desktop", () => {
    const phone = load();
    phone.click();
    expect(phone.hint.hidden).toBe(false);
    expect(phone.parts["[data-hint-android]"]!.hidden).toBe(false);
    expect(phone.parts["[data-hint-desktop]"]!.hidden).toBe(true);
    const desk = load({ ua: "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0" });
    desk.click();
    expect(desk.parts["[data-hint-android]"]!.hidden).toBe(true);
    expect(desk.parts["[data-hint-desktop]"]!.hidden).toBe(false);
  });
});

describe("after a successful install", () => {
  const MSG = "iDo is installed. Open it from your home screen or app list.";
  it("an accepted prompt says so in place of each button, and never scrolls to the install steps", async () => {
    const page = load({ promptBeforeScript: true, accept: true });
    page.click();
    await Promise.resolve(); await Promise.resolve();
    expect(page.buttons[0]).toMatchObject({ textContent: "Installed" });
    expect(page.buttons[0]!.attrs["aria-disabled"]).toBe("true");
    expect(page.replacedWith).toHaveLength(3);
    expect(page.replacedWith.every((p) => (p as { textContent: string }).textContent === MSG)).toBe(true);
    expect(page.hint.hidden).toBe(true);
    expect(page.scrolled).toEqual([]);
  });

  it("appinstalled does the same, once, even when it comes after the accepted prompt", () => {
    const page = load();
    page.fire("appinstalled", {});
    page.fire("appinstalled", {});
    expect(page.replacedWith).toHaveLength(3);
    expect(page.scrolled).toEqual([]);
  });
});
