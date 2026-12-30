// The landing gate. On the web every signed out visit in a browser (not the installed app) is sent to the static page
// at /landing/, unless the browser was chosen in this browser session. The loop guards (offline, booted at /landing,
// once per page load), "/?browser", the installed app, and Android and iOS builds, which never redirect.
import { act, render, screen } from "@testing-library/react-native";
import { StrictMode } from "react";
import { Platform, Text } from "react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { NotSignedIn } from "../../../garmin/auth/index.ts";
import { createMemoryPrefs, type Prefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { WELCOME_SEEN_PREF } from "../../../prefs/welcome.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession, type Session } from "../../../session/session.ts";
import { createInstallStore } from "../../../web/install.ts";
import { fakeWindow } from "../../../web/__tests__/installWindow.ts";
import { InstallProvider } from "../../install/useInstall.tsx";
import { ConnectScreen } from "../../login/ConnectScreen.tsx";
import * as browser from "../browser.ts";
import { LandingGate } from "../LandingGate.tsx";
import { LICENSE_URL, REPO_URL } from "../links.ts";

jest.mock("../browser.ts", () => ({
  LANDING_PATH: "/landing/",
  hasBrowserParam: jest.fn(), takeBrowserParam: jest.fn(), bootedAtLanding: jest.fn(), resetToRoot: jest.fn(), isOnline: jest.fn(),
  browserChosen: jest.fn(), chooseBrowser: jest.fn(), goToLanding: jest.fn(), launchedAsApp: jest.fn(),
}));
const b = browser as jest.Mocked<typeof browser>;

function sessionOf(restore: () => Promise<{ displayName: string }>, saved: boolean): Session {
  return createSession({
    auth: { login: async () => ({ displayName: "T" }), restore, logout: async () => undefined, authedFetch: async () => new Response(null, { status: 204 }) },
    peekTokens: async () => (saved ? { displayName: "T" } : null), now: () => 0, openCache: async () => ({ cache: new MemoryCache(), clear: async () => undefined }),
  });
}
const signedOutSession = (): Session => sessionOf(async () => { throw new NotSignedIn(); }, false);
// A restore that fails with a token on file: signedOut with an error to explain.
const failedSession = (): Session => sessionOf(async () => { throw new Error("Garmin said no"); }, true);
const connectedSession = (): Session => sessionOf(async () => ({ displayName: "T" }), true);

const CHILD = "the sign-in flow";
// The session restores in a few promise turns; a state change after it needs them all.
const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

interface Opts { standalone?: boolean; prefs?: Prefs; session?: Session; os?: "web" | "ios"; real?: boolean; strict?: boolean }
async function visit(o: Opts = {}) {
  jest.replaceProperty(Platform, "OS", o.os ?? "web");
  jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 390, height: 800, scale: 1, fontScale: 1 });
  const prefs = o.prefs ?? createMemoryPrefs();
  const store = createInstallStore(fakeWindow(o.standalone === true ? { standalone: true } : {}).win);
  const tree = (
    <InstallProvider store={store}><PrefsProvider prefs={prefs}><SessionProvider session={o.session ?? signedOutSession()}>
      <LandingGate>{o.real === true ? <ConnectScreen /> : <Text>{CHILD}</Text>}</LandingGate>
    </SessionProvider></PrefsProvider></InstallProvider>
  );
  await render(o.strict === true ? <StrictMode>{tree}</StrictMode> : tree);
  await flush();
  return { prefs };
}

beforeEach(() => {
  b.hasBrowserParam.mockReturnValue(false);
  b.bootedAtLanding.mockReturnValue(false);
  b.isOnline.mockReturnValue(true);
  b.browserChosen.mockReturnValue(false);
  b.launchedAsApp.mockReturnValue(false);
});
afterEach(() => { jest.resetAllMocks(); jest.restoreAllMocks(); });

describe("every signed out visit in a browser", () => {
  it("is sent to /landing/ once, with a blank page frame meanwhile", async () => {
    await visit();
    expect(b.goToLanding).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("landing-blank")).toBeTruthy();
    expect(screen.queryByText(CHILD)).toBeNull();
  });

  it("is sent even when the welcome was seen and the old skip is stored: those no longer decide it", async () => {
    const prefs = createMemoryPrefs();
    prefs.set(WELCOME_SEEN_PREF, true);
    // The old key from earlier visits, still in this browser's storage: it must not matter.
    prefs.set({ name: "landingSkipped", fallback: false, is: (v): v is boolean => typeof v === "boolean" }, true);
    await visit({ prefs });
    expect(b.goToLanding).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(CHILD)).toBeNull();
  });

  it("is sent after a failed sign-in on file too (signed out with an error)", async () => {
    await visit({ session: failedSession() });
    expect(b.goToLanding).toHaveBeenCalledTimes(1);
  });

  it("goes once per page load even where effects run twice", async () => {
    // A session already signed out at mount, under StrictMode: the redirect effect runs twice on mount.
    jest.replaceProperty(Platform, "OS", "web");
    const out = { state: { kind: "signedOut" }, subscribe: () => () => undefined, start: async () => undefined } as unknown as Session;
    const store = createInstallStore(fakeWindow().win);
    await render(<StrictMode><InstallProvider store={store}><PrefsProvider prefs={createMemoryPrefs()}><SessionProvider session={out}><LandingGate><Text>{CHILD}</Text></LandingGate></SessionProvider></PrefsProvider></InstallProvider></StrictMode>);
    await flush();
    expect(b.goToLanding).toHaveBeenCalledTimes(1);
  });
});

describe("who is not sent", () => {
  it("someone who chose the browser in this session stays on the form", async () => {
    b.browserChosen.mockReturnValue(true);
    await visit();
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(screen.getByText(CHILD)).toBeTruthy();
  });

  it("a signed out visitor whose sign-in failed in a session where they chose the browser stays and sees the error form", async () => {
    b.browserChosen.mockReturnValue(true);
    await visit({ session: failedSession() });
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(screen.getByText(CHILD)).toBeTruthy();
  });

  it("is not sent when offline: the sign-in flow shows", async () => {
    b.isOnline.mockReturnValue(false);
    await visit();
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(screen.getByText(CHILD)).toBeTruthy();
  });

  it("is not sent when signed in, and the visit counts as choosing the browser", async () => {
    const session = connectedSession();
    await visit({ session });
    expect(session.state.kind).toBe("connected");
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(screen.getByText(CHILD)).toBeTruthy();
    expect(b.chooseBrowser).toHaveBeenCalled(); // so a disconnect in this session stays on the form, with its notice
  });

  it("a visitor who signs out later in a session where they were signed in stays on the form", async () => {
    const session = connectedSession();
    await visit({ session });
    await act(async () => { await session.disconnect(); });
    await flush();
    expect(session.state.kind).toBe("signedOut");
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(screen.getByText(CHILD)).toBeTruthy();
  });

  it("is never sent on Android or iOS builds", async () => {
    await visit({ os: "ios" });
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(b.hasBrowserParam).not.toHaveBeenCalled();
    expect(b.chooseBrowser).not.toHaveBeenCalled();
    expect(screen.getByText(CHILD)).toBeTruthy();
  });
});

// The real connect flow behind the gate, on a phone: the welcome pager would repeat the landing, so neither path shows it.
describe("straight to the sign-in form on a phone", () => {
  it("'/?browser' marks the session and the welcome, and shows the form, not the pager or a redirect", async () => {
    b.hasBrowserParam.mockReturnValue(true);
    const { prefs } = await visit({ real: true });
    expect(screen.getByLabelText("Garmin email")).toBeTruthy();
    expect(screen.queryByTestId("welcome-pager")).toBeNull();
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(b.chooseBrowser).toHaveBeenCalled();
    expect(prefs.get(WELCOME_SEEN_PREF)).toBe(true);
  });

  it("'/?browser' wins over being offline", async () => {
    b.hasBrowserParam.mockReturnValue(true);
    b.isOnline.mockReturnValue(false);
    await visit({ real: true });
    expect(screen.getByLabelText("Garmin email")).toBeTruthy();
    expect(screen.queryByTestId("welcome-pager")).toBeNull();
  });

  it("the installed app (standalone) marks only the welcome, shows the form, and never redirects", async () => {
    const { prefs } = await visit({ real: true, standalone: true });
    expect(screen.getByLabelText("Garmin email")).toBeTruthy();
    expect(screen.queryByTestId("welcome-pager")).toBeNull();
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(b.chooseBrowser).not.toHaveBeenCalled();
    expect(prefs.get(WELCOME_SEEN_PREF)).toBe(true);
  });

  it("opened at the manifest's start_url (\"/?app\") with no standalone display mode, it is still the installed app: form, never the landing", async () => {
    b.launchedAsApp.mockReturnValue(true);
    const { prefs } = await visit({ real: true });
    expect(screen.getByLabelText("Garmin email")).toBeTruthy();
    expect(screen.queryByTestId("welcome-pager")).toBeNull();
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(prefs.get(WELCOME_SEEN_PREF)).toBe(true);
  });

  it("marks once, in one blank frame, before the pager could render", async () => {
    const prefs = createMemoryPrefs();
    const set = jest.spyOn(prefs, "set");
    await visit({ real: true, standalone: true, prefs });
    expect(set).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("welcome-pager")).toBeNull();
  });

  it("a plain first visit goes to the landing and never renders the pager", async () => {
    await visit({ real: true });
    expect(b.goToLanding).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("welcome-pager")).toBeNull();
    expect(screen.queryByLabelText("Garmin email")).toBeNull();
  });
});

// The shell served for a /landing address must not leave the router at /landing, and must not bounce back.
describe("the app booted at a /landing address", () => {
  it("goes back to / before the connect flow renders, marks the session, and never redirects", async () => {
    b.bootedAtLanding.mockReturnValue(true);
    const rootedWhenRendered: boolean[] = [];
    function Probe() { rootedWhenRendered.push(b.resetToRoot.mock.calls.length > 0); return <ConnectScreen />; }
    jest.replaceProperty(Platform, "OS", "web");
    jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 390, height: 800, scale: 1, fontScale: 1 });
    const store = createInstallStore(fakeWindow().win);
    await render(<InstallProvider store={store}><PrefsProvider prefs={createMemoryPrefs()}><SessionProvider session={signedOutSession()}><LandingGate><Probe /></LandingGate></SessionProvider></PrefsProvider></InstallProvider>);
    await flush();
    expect(b.resetToRoot).toHaveBeenCalled();
    expect(rootedWhenRendered.length).toBeGreaterThan(0);
    expect(rootedWhenRendered.every(Boolean)).toBe(true); // never rendered before the address was reset
    expect(b.chooseBrowser).toHaveBeenCalled();
    expect(b.goToLanding).not.toHaveBeenCalled();
    expect(screen.getByTestId("welcome-pager")).toBeTruthy(); // the connect flow as it is when welcome is not seen
  });

  it("is left alone at /", async () => {
    await visit();
    expect(b.resetToRoot).not.toHaveBeenCalled();
  });

  it("is not done on Android or iOS builds", async () => {
    b.bootedAtLanding.mockReturnValue(true);
    await visit({ os: "ios" });
    expect(b.resetToRoot).not.toHaveBeenCalled();
  });
});

describe("the links", () => {
  it("point at the repository and its licence", () => {
    expect(REPO_URL).toBe("https://github.com/irfanbuild/ido");
    expect(LICENSE_URL).toBe("https://github.com/irfanbuild/ido/blob/main/LICENSE");
  });
});

// The helpers themselves, against a fake window. Each test loads the module afresh: it keeps module state.
describe("browser helpers", () => {
  type G = { location?: unknown; history?: unknown; sessionStorage?: unknown; navigator?: unknown; __idoBrowserParam?: unknown };
  const g = globalThis as unknown as G;
  const saved = { ...g };
  const fresh = (): typeof browser => {
    let m: typeof browser | undefined;
    jest.isolateModules(() => { m = jest.requireActual<typeof browser>("../browser.ts"); });
    return m!;
  };
  afterEach(() => {
    Object.assign(g, saved);
    for (const k of ["location", "sessionStorage", "__idoBrowserParam"] as const) if (saved[k] === undefined) delete g[k];
  });
  const loc = (over: object = {}) => ({ search: "", pathname: "/", hash: "", replace: jest.fn(), ...over });

  it("takes the parameter out, keeping other parameters and the hash, and remembers it was there", () => {
    const replaceState = jest.fn();
    g.location = loc({ search: "?a=1&browser&b=2", hash: "#x" });
    g.history = { replaceState, state: null };
    const real = fresh(); // the module takes it when it loads
    expect(replaceState).toHaveBeenCalledWith(null, "", "/?a=1&b=2#x");
    expect(real.hasBrowserParam()).toBe(true);
  });

  it("trusts the head script's flag, and sees no parameter otherwise", () => {
    g.__idoBrowserParam = true;
    expect(fresh().hasBrowserParam()).toBe(true);
    delete g.__idoBrowserParam;
    g.location = loc();
    expect(fresh().hasBrowserParam()).toBe(false);
  });

  it("goes to /landing/ with replace, so Back does not return to a blank page", () => {
    const replace = jest.fn();
    g.location = loc({ replace });
    fresh().goToLanding();
    expect(replace).toHaveBeenCalledWith("/landing/");
  });

  it("knows a /landing address, and resets to / keeping nothing", () => {
    const replaceState = jest.fn();
    g.history = { replaceState, state: { key: 1 } };
    const real = fresh();
    for (const [path, at] of [["/landing", true], ["/landing/", true], ["/landing/index.html", true], ["/", false], ["/landings", false], ["/today", false]] as const) {
      g.location = loc({ pathname: path });
      expect(real.bootedAtLanding()).toBe(at);
    }
    real.resetToRoot();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/");
    delete g.location;
    expect(real.bootedAtLanding()).toBe(false);
  });

  it("is offline only when the browser says so", () => {
    const real = fresh();
    g.navigator = { onLine: false };
    expect(real.isOnline()).toBe(false);
    g.navigator = { onLine: true };
    expect(real.isOnline()).toBe(true);
    g.navigator = {};
    expect(real.isOnline()).toBe(true);
  });

  it("remembers the browser choice for the session, and a new session (empty storage) asks again", () => {
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    const real = fresh();
    expect(real.browserChosen()).toBe(false);
    real.chooseBrowser();
    expect(real.browserChosen()).toBe(true);
    expect(store.get("ido.browserChosen")).toBe("1");
    store.clear(); // a new session: nothing stored, and a fresh page load has no module memory either
    expect(fresh().browserChosen()).toBe(false);
  });

  it("keeps the choice in memory for the page load when storage is blocked", () => {
    const blocked = () => { throw new Error("blocked"); };
    g.sessionStorage = { getItem: blocked, setItem: blocked };
    const real = fresh();
    expect(real.browserChosen()).toBe(false);
    expect(() => { real.chooseBrowser(); }).not.toThrow();
    expect(real.browserChosen()).toBe(true);
  });

  it("does nothing where there is no window", () => {
    delete g.location;
    delete g.sessionStorage;
    const real = fresh();
    expect(real.hasBrowserParam()).toBe(false);
    expect(() => { real.goToLanding(); real.chooseBrowser(); real.resetToRoot(); }).not.toThrow();
    expect(real.bootedAtLanding()).toBe(false);
  });
});
