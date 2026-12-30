// The install buttons on the welcome screens and in More, the iPhone how-to card, and the one-time nudge
// on Today, over a store made from a fake window. On Android and iOS builds none of it renders.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactElement } from "react";
import { Platform } from "react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { NotSignedIn } from "../../../garmin/auth/index.ts";
import { INSTALL_NUDGE_PREF } from "../../../prefs/installNudge.ts";
import { createMemoryPrefs, type Prefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { createInstallStore } from "../../../web/install.ts";
import { fakeWindow, IPHONE_CHROME, IPHONE_FACEBOOK, IPHONE_SAFARI, pendingPromptEvent, promptEvent } from "../../../web/__tests__/installWindow.ts";
import { ConnectScreen } from "../../login/ConnectScreen.tsx";
import { InstallSection } from "../../more/InstallSection.tsx";
import { PALETTES } from "../../tokens.ts";
import { focusElement } from "../focus.ts";
import { InstallNudge, NUDGE_TITLE } from "../InstallNudge.tsx";
import { InstallProvider } from "../useInstall.tsx";

jest.mock("../focus.ts", () => ({ focusElement: jest.fn() }));
const focused = focusElement as jest.Mock;

const NOW = Date.parse("2026-12-02T12:00:00Z");
type Where = "android" | "iphone-safari" | "iphone-chrome" | "iphone-inapp" | "firefox";
function store(where: Where) {
  const w = fakeWindow(where === "android" ? {} : where === "firefox" ? { ua: "Firefox/133.0", platform: "Linux x86_64", touch: 0 } : { ua: where === "iphone-safari" ? IPHONE_SAFARI : where === "iphone-inapp" ? IPHONE_FACEBOOK : IPHONE_CHROME, platform: "iPhone" });
  const s = createInstallStore(w.win);
  const event = promptEvent();
  if (where === "android") w.fire("beforeinstallprompt", event);
  return { store: s, event, fire: w.fire };
}

// Android Chrome whose prompt stays up until the test answers it.
function pendingStore() {
  const w = fakeWindow();
  const s = createInstallStore(w.win);
  const { event, choose } = pendingPromptEvent();
  w.fire("beforeinstallprompt", event);
  return { store: s, event, choose, fire: w.fire };
}
const installButton = () => screen.getByRole("button", { name: "Install iDo" });

beforeEach(() => { jest.replaceProperty(Platform, "OS", "web"); focused.mockClear(); });
afterEach(() => { jest.restoreAllMocks(); });

function signedOutSession() {
  return createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => { throw new NotSignedIn(); }, logout: async () => undefined, authedFetch: async () => new Response(null, { status: 204 }) },
    peekTokens: async () => null, now: () => 0, openCache: async () => ({ cache: new MemoryCache(), clear: async () => undefined }),
  });
}
async function welcome(width: number, where: Where) {
  jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width, height: 800, scale: 1, fontScale: 1 });
  const s = store(where);
  await render(<InstallProvider store={s.store}><PrefsProvider prefs={createMemoryPrefs()}><SessionProvider session={signedOutSession()}><ConnectScreen /></SessionProvider></PrefsProvider></InstallProvider>);
  await screen.findByTestId(width >= 900 ? "connect-panes" : "welcome-pager");
  return s;
}

describe("welcome", () => {
  it("wide: an Install line and button beside the three points, and the browser prompt on press", async () => {
    const { event } = await welcome(1280, "android");
    expect(screen.getByText("Works best added to your home screen.")).toBeTruthy();
    await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Install iDo" })); });
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Install iDo" })).toBeNull(); // the prompt is used up
  });

  it("keeps the button, and says nothing is expanded, while the browser's prompt is up", async () => {
    jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 1280, height: 800, scale: 1, fontScale: 1 });
    const { store: s, choose } = pendingStore();
    await render(<InstallProvider store={s}><PrefsProvider prefs={createMemoryPrefs()}><SessionProvider session={signedOutSession()}><ConnectScreen /></SessionProvider></PrefsProvider></InstallProvider>);
    await screen.findByTestId("connect-panes");
    expect(installButton()).not.toBeExpanded(); // a real prompt is not a disclosure
    expect(installButton()).not.toBeCollapsed();
    await act(async () => { await fireEvent.press(installButton()); });
    expect(installButton()).toBeTruthy(); // still there, with its focus, until the user chooses
    expect(focused).not.toHaveBeenCalled();
    await act(async () => { choose("dismissed"); });
    expect(screen.queryByRole("button", { name: "Install iDo" })).toBeNull(); // and the used up event is gone
  });

  it("phone: the same on the last of the three screens", async () => {
    await welcome(390, "android");
    expect(screen.getByTestId("welcome-pager")).toBeTruthy();
    // Off screen until the third page, so a screen reader skips it until then.
    expect(screen.getByTestId("install-panel", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByLabelText("Install iDo", { includeHiddenElements: true })).toBeTruthy();
  });

  it("shows nothing where installing cannot work: desktop Firefox, and native builds", async () => {
    await welcome(1280, "firefox");
    expect(screen.queryByTestId("install-panel")).toBeNull();
    await screen.unmount();
    jest.replaceProperty(Platform, "OS", "ios");
    await welcome(1280, "android");
    expect(screen.queryByTestId("install-panel")).toBeNull();
  });

  it("iPhone Safari: the button opens the Share card, which closes again, with focus going in and back out", async () => {
    await welcome(1280, "iphone-safari");
    expect(screen.queryByTestId("install-coach")).toBeNull();
    expect(installButton()).toBeCollapsed();
    await act(async () => { await fireEvent.press(installButton()); });
    expect(screen.getByText("Tap Share (or ••• then Share), then Add to Home Screen.")).toBeTruthy();
    expect(screen.getByText("The home-screen app keeps its own data, so you sign in once more there.")).toBeTruthy();
    expect(installButton()).toBeExpanded();
    expect(focused).toHaveBeenCalledTimes(1); // into the card's words
    const intoCard = focused.mock.calls[0][0];
    expect(screen.getByTestId("install-coach").props.accessibilityLiveRegion).toBeUndefined(); // focus announces it
    await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Close install help" })); });
    expect(screen.queryByTestId("install-coach")).toBeNull();
    expect(focused).toHaveBeenCalledTimes(2); // and back to the button
    expect(focused.mock.calls[1][0]).not.toBe(intoCard);
    expect(installButton()).toBeCollapsed();
  });

  it("iPhone Chrome, Edge and Firefox: the same Share steps, with where Share is", async () => {
    await welcome(1280, "iphone-chrome");
    await act(async () => { await fireEvent.press(installButton()); });
    expect(screen.getByText("Tap Share, then Add to Home Screen.")).toBeTruthy();
    expect(screen.getByText(/In Chrome, Share is in the address bar/)).toBeTruthy();
    expect(screen.queryByText(/Open getido.app in Safari/)).toBeNull();
  });

  it("an app's own browser says to open Safari", async () => {
    await welcome(1280, "iphone-inapp");
    await act(async () => { await fireEvent.press(installButton()); });
    expect(screen.getByText("Open getido.app in Safari to install.")).toBeTruthy();
    expect(screen.queryByText(/Tap Share/)).toBeNull();
  });

  it("hides once installed", async () => {
    const { fire } = await welcome(1280, "android");
    await act(async () => { fire("appinstalled"); });
    expect(screen.queryByTestId("install-panel")).toBeNull();
  });
});

describe("More", () => {
  const more = (where: Where) => {
    const s = store(where);
    return { ...s, ui: (<InstallProvider store={s.store}><InstallSection theme={PALETTES.light} /></InstallProvider>) as ReactElement };
  };

  it("has an Install row that asks the browser", async () => {
    const { ui, event } = more("android");
    await render(ui);
    expect(screen.getByRole("header", { name: "Install" })).toBeTruthy();
    await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Install iDo" })); });
    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it("opens the how-to card on iPhone Safari, and reports it expanded only then", async () => {
    await render(more("iphone-safari").ui);
    expect(installButton()).toBeCollapsed();
    await act(async () => { await fireEvent.press(installButton()); });
    expect(screen.getByText("Tap Share (or ••• then Share), then Add to Home Screen.")).toBeTruthy();
    expect(installButton()).toBeExpanded();
  });

  it("has no expanded state on the browser prompt path", async () => {
    await render(more("android").ui);
    expect(installButton()).not.toBeExpanded();
    expect(installButton()).not.toBeCollapsed();
  });

  it("is absent on desktop Firefox and on native builds", async () => {
    await render(more("firefox").ui);
    expect(screen.queryByText("Install iDo")).toBeNull();
    await screen.unmount();
    jest.replaceProperty(Platform, "OS", "android");
    await render(more("android").ui);
    expect(screen.queryByText("Install iDo")).toBeNull();
  });
});

describe("the nudge on Today", () => {
  async function today(o: { where?: Where; synced?: boolean; demo?: boolean; prefs?: Prefs; installStore?: Pick<ReturnType<typeof store>, "store" | "fire"> } = {}) {
    const cache = new MemoryCache();
    if (o.synced !== false) await cache.setSyncState("last_sync_at", new Date(NOW).toISOString());
    const session = createSession({
      auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response(null, { status: 204 }) },
      peekTokens: async () => ({ displayName: "T" }), now: () => NOW, demo: o.demo, openCache: async () => ({ cache, clear: async () => undefined }),
    });
    const s = o.installStore ?? store(o.where ?? "android");
    const prefs = o.prefs ?? createMemoryPrefs();
    const ui = <InstallProvider store={s.store}><PrefsProvider prefs={prefs}><SessionProvider session={session}><InstallNudge /></SessionProvider></PrefsProvider></InstallProvider>;
    await render(ui);
    await act(async () => { await session.start(); });
    return { ...s, prefs, ui, session };
  }

  it("shows after the first sync with Install and Not now", async () => {
    await today();
    expect(screen.getByText(NUDGE_TITLE)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Install iDo" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
  });

  it("waits for a sync, and keeps out of demo mode", async () => {
    await today({ synced: false });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
    await screen.unmount();
    await today({ demo: true });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
  });

  it("Not now ends it for good, across a restart", async () => {
    const first = await today();
    await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Not now" })); });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
    expect(first.prefs.get(INSTALL_NUDGE_PREF)).toBe(true);
    await screen.unmount();
    await today({ prefs: first.prefs, installStore: first });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
  });

  it("Install asks the browser, keeps the button while it asks, and is done at the answer", async () => {
    const pending = pendingStore();
    const { prefs } = await today({ installStore: pending });
    expect(installButton()).not.toBeExpanded();
    await act(async () => { await fireEvent.press(installButton()); });
    expect(pending.event.prompt).toHaveBeenCalledTimes(1);
    expect(installButton()).toBeTruthy(); // nothing moves while the browser's prompt is up
    expect(prefs.get(INSTALL_NUDGE_PREF)).toBe(false);
    await act(async () => { pending.choose("dismissed"); });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
    expect(prefs.get(INSTALL_NUDGE_PREF)).toBe(true);
  });

  it("on iPhone Safari Install opens the card in place and counts as done at once; closing it clears the nudge", async () => {
    const { prefs } = await today({ where: "iphone-safari" });
    await act(async () => { await fireEvent.press(installButton()); });
    expect(screen.getByText("Tap Share (or ••• then Share), then Add to Home Screen.")).toBeTruthy();
    expect(screen.getByText(NUDGE_TITLE)).toBeTruthy(); // the card stays up until it is closed
    expect(prefs.get(INSTALL_NUDGE_PREF)).toBe(true); // the home-screen app has its own storage, so do not wait for Close
    await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Close install help" })); });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
  });

  it("on iPhone Safari, once done, a restart does not show it again", async () => {
    const first = await today({ where: "iphone-safari" });
    await act(async () => { await fireEvent.press(installButton()); });
    await screen.unmount();
    await today({ prefs: first.prefs, installStore: first });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
  });

  it("an install done elsewhere ends it, so it never returns when the tab is used again", async () => {
    const { fire, prefs } = await today();
    await act(async () => { fire("appinstalled"); });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
    expect(prefs.get(INSTALL_NUDGE_PREF)).toBe(true);
  });

  it("never shows where installing is impossible, or on native", async () => {
    await today({ where: "firefox" });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
    await screen.unmount();
    jest.replaceProperty(Platform, "OS", "android");
    await today({ where: "android" });
    expect(screen.queryByText(NUDGE_TITLE)).toBeNull();
  });
});

describe("startup", () => {
  it("the root layout imports the install store for its side effect, so the early prompt is caught", () => {
    const layout = readFileSync(join(__dirname, "../../../../app/_layout.tsx"), "utf8");
    expect(layout).toMatch(/^import "\.\.\/src\/web\/install\.ts";$/m);
  });
});
