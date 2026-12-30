// The install store over a fake window: the prompt is caught, shown once, and every install UI hides
// once the app is added or already runs standalone.
import { createInstallStore, detectPlatform } from "../install.ts";
import { DESKTOP_FIREFOX, fakeWindow, IPAD_DESKTOP, IPHONE_CHROME, IPHONE_EDGE, IPHONE_FACEBOOK, IPHONE_FIREFOX, IPHONE_GOOGLE_APP, IPHONE_INSTAGRAM, IPHONE_LINE, IPHONE_LINKEDIN, IPHONE_SAFARI, IPHONE_TWITTER, MAC_SAFARI, pendingPromptEvent, promptEvent } from "./installWindow.ts";

describe("the browser prompt", () => {
  it("is caught and held back, so our own button can ask for it", () => {
    const { win, fire } = fakeWindow();
    const store = createInstallStore(win);
    expect(store.getState()).toMatchObject({ canPrompt: false, installed: false, canInstall: false });
    const event = promptEvent();
    fire("beforeinstallprompt", event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(store.getState()).toMatchObject({ canPrompt: true, canInstall: true, platformHint: "other" });
  });

  it("keeps the prompt held until the user has chosen, then drops it", async () => {
    const { win, fire } = fakeWindow();
    const store = createInstallStore(win);
    const { event, choose } = pendingPromptEvent();
    fire("beforeinstallprompt", event);
    const first = store.promptInstall();
    const second = store.promptInstall(); // a second press joins the prompt on screen
    await Promise.resolve();
    expect(store.getState().canPrompt).toBe(true); // the button stays while the browser asks
    expect(event.prompt).toHaveBeenCalledTimes(1);
    choose("dismissed");
    await expect(first).resolves.toBe("dismissed");
    await expect(second).resolves.toBe("dismissed");
    expect(store.getState().canPrompt).toBe(false);
    await expect(store.promptInstall()).resolves.toBe("unavailable");
  });

  it("is shown once, waits for the choice and is then dropped", async () => {
    const { win, fire } = fakeWindow();
    const store = createInstallStore(win);
    const event = promptEvent("accepted");
    fire("beforeinstallprompt", event);
    await expect(store.promptInstall()).resolves.toBe("accepted");
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(store.getState().canPrompt).toBe(false);
    await expect(store.promptInstall()).resolves.toBe("unavailable");
    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it("reports a dismissal, and a prompt that throws counts as one", async () => {
    const a = fakeWindow();
    const dismissed = createInstallStore(a.win);
    a.fire("beforeinstallprompt", promptEvent("dismissed"));
    await expect(dismissed.promptInstall()).resolves.toBe("dismissed");
    const b = fakeWindow();
    const broken = createInstallStore(b.win);
    b.fire("beforeinstallprompt", { preventDefault: () => undefined, prompt: async () => { throw new Error("no"); }, userChoice: new Promise(() => undefined) });
    await expect(broken.promptInstall()).resolves.toBe("dismissed");
    expect(broken.getState().canPrompt).toBe(false);
  });

  it("tells subscribers once per change, with a new state object only then", () => {
    const { win, fire } = fakeWindow();
    const store = createInstallStore(win);
    const listener = jest.fn();
    const off = store.subscribe(listener);
    const before = store.getState();
    fire("beforeinstallprompt", promptEvent());
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState()).not.toBe(before);
    const after = store.getState();
    fire("beforeinstallprompt", promptEvent()); // a second event changes nothing visible
    expect(store.getState()).toBe(after);
    off();
    fire("appinstalled");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("installed", () => {
  it("appinstalled hides everything and drops the held prompt", async () => {
    const { win, fire } = fakeWindow();
    const store = createInstallStore(win);
    fire("beforeinstallprompt", promptEvent());
    fire("appinstalled");
    expect(store.getState()).toMatchObject({ installed: true, canPrompt: false, canInstall: false });
    await expect(store.promptInstall()).resolves.toBe("unavailable");
  });

  it("a standalone window is installed from the start", () => {
    expect(createInstallStore(fakeWindow({ standalone: true }).win).getState()).toMatchObject({ installed: true, canInstall: false });
  });

  it("opened at the manifest's start_url (the head script's flag or its session key), it is installed in any display mode", () => {
    const flagged = fakeWindow().win;
    flagged.__idoAppLaunch = true;
    expect(createInstallStore(flagged).getState()).toMatchObject({ installed: true, canInstall: false });
    const kept = fakeWindow().win;
    kept.sessionStorage = { getItem: (k) => (k === "ido.appLaunch" ? "1" : null) };
    expect(createInstallStore(kept).getState().installed).toBe(true);
    const blocked = fakeWindow().win;
    blocked.sessionStorage = { getItem: () => { throw new Error("blocked"); } };
    expect(createInstallStore(blocked).getState().installed).toBe(false);
  });

  it("an installed app in another display mode (minimal-ui, window controls overlay) is installed too; a browser tab, fullscreen included, is not", () => {
    for (const mode of ["minimal-ui", "window-controls-overlay"]) {
      const { win } = fakeWindow();
      win.matchMedia = (q) => ({ matches: q === `(display-mode: ${mode})` });
      expect(createInstallStore(win).getState().installed).toBe(true);
    }
    const { win } = fakeWindow();
    win.matchMedia = (q) => ({ matches: q === "(display-mode: browser)" });
    expect(createInstallStore(win).getState().installed).toBe(false);
    const f11 = fakeWindow().win;
    f11.matchMedia = (q) => ({ matches: q === "(display-mode: fullscreen)" });
    expect(createInstallStore(f11).getState().installed).toBe(false);
  });

  it("iOS home screen apps say so with navigator.standalone, and then show no how-to", () => {
    const state = createInstallStore(fakeWindow({ ua: IPHONE_SAFARI, navStandalone: true }).win).getState();
    expect(state).toMatchObject({ installed: true, platformHint: "ios-safari", canInstall: false });
  });

  it("a prompt that arrives in a standalone window is ignored", () => {
    const { win, fire } = fakeWindow({ standalone: true });
    const store = createInstallStore(win);
    fire("beforeinstallprompt", promptEvent());
    expect(store.getState()).toMatchObject({ canPrompt: false, canInstall: false });
  });
});

describe("where it runs", () => {
  it("tells iOS Safari, Chrome, Edge and Firefox, and apps' own webviews apart", () => {
    const hint = (ua: string, platform = "iPhone") => detectPlatform({ userAgent: ua, platform, maxTouchPoints: 5 });
    expect(hint(IPHONE_SAFARI)).toBe("ios-safari");
    for (const ua of [IPHONE_CHROME, IPHONE_FIREFOX, IPHONE_EDGE]) expect(hint(ua)).toBe("ios-browser");
    for (const ua of [IPHONE_FACEBOOK, IPHONE_INSTAGRAM, IPHONE_GOOGLE_APP, IPHONE_LINE, IPHONE_TWITTER, IPHONE_LINKEDIN]) expect(hint(ua)).toBe("ios-inapp");
  });

  it("knows an iPad that asks for desktop sites, and a real Mac", () => {
    expect(detectPlatform({ userAgent: IPAD_DESKTOP, platform: "MacIntel", maxTouchPoints: 5 })).toBe("ios-safari");
    expect(detectPlatform({ userAgent: IPAD_DESKTOP, platform: "MacIntel", maxTouchPoints: 0 })).toBe("other");
    expect(detectPlatform({ userAgent: MAC_SAFARI, platform: "MacIntel" })).toBe("other");
  });

  it("offers a how-to on iOS with no prompt, and nothing on desktop Firefox or Safari", () => {
    expect(createInstallStore(fakeWindow({ ua: IPHONE_SAFARI, platform: "iPhone" }).win).getState()).toMatchObject({ canPrompt: false, canInstall: true, platformHint: "ios-safari" });
    expect(createInstallStore(fakeWindow({ ua: IPHONE_CHROME, platform: "iPhone" }).win).getState()).toMatchObject({ canInstall: true, platformHint: "ios-browser" });
    expect(createInstallStore(fakeWindow({ ua: IPHONE_FACEBOOK, platform: "iPhone" }).win).getState()).toMatchObject({ canInstall: true, platformHint: "ios-inapp" });
    expect(createInstallStore(fakeWindow({ ua: DESKTOP_FIREFOX, platform: "Linux x86_64", touch: 0 }).win).getState().canInstall).toBe(false);
    expect(createInstallStore(fakeWindow({ ua: MAC_SAFARI, platform: "MacIntel", touch: 0 }).win).getState().canInstall).toBe(false);
  });

  it("without a window (native, Node) it offers nothing and does not throw", async () => {
    const store = createInstallStore(undefined);
    expect(store.getState()).toMatchObject({ canPrompt: false, installed: false, canInstall: false, platformHint: "other" });
    await expect(store.promptInstall()).resolves.toBe("unavailable");
  });
});
