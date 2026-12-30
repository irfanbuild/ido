// The More screen over a real session and an in-memory cache, one test per group.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { AccessibilityInfo, Linking, Platform, ScrollView, Share, StyleSheet } from "react-native";
import packageJson from "../../../../package.json";
import { MemoryCache } from "../../../cache/index.ts";
import { Network } from "../../../garmin/auth/index.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { THEME_PREF } from "../../../prefs/theme.ts";
import { WELCOME_SEEN_PREF } from "../../../prefs/welcome.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { blank } from "../../../today/__tests__/helpers.ts";
import { PALETTES } from "../../tokens.ts";
import { ExplainerScreen, RELAY_HOWTO_URL } from "../ExplainerScreen.tsx";
import { LICENCES } from "../licences.ts";
import { EXPORT_LIMIT, FEEDBACK_URL, MoreScreen, REPO_URL, SITE_URL, versionLine } from "../MoreScreen.tsx";
import { ConnectScreen } from "../../login/ConnectScreen.tsx";
import { RemovedNotice } from "../RemovedNotice.tsx";

const NOW = Date.parse("2026-12-02T12:00:00Z");
let mockParams: { section?: string } = {};
jest.mock("expo-router", () => ({ ...jest.requireActual("expo-router"), useLocalSearchParams: () => mockParams }));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { version: "1.2.3", extra: { buildDate: "2026-12-20T23:30:00.000Z" } } } }));

async function show(o: { demo?: boolean; offline?: boolean; saved?: Map<string, string>; name?: string; connect?: boolean } = {}) {
  const cache = new MemoryCache();
  for (const date of ["2026-12-01", "2026-12-02"]) await cache.upsertDailySummary(blank(date));
  await cache.upsertActivities([{ id: 1, name: null, startUtc: "2026-12-02T07:00:00Z", startLocal: "2026-12-02T09:00:00", type: "strength_training", durationSeconds: 60, calories: 1, avgHeartRate: null }]);
  await cache.replaceStrengthSets(1, [0, 1, 2].map((order) => ({ activityId: 1, order, exerciseKey: null, reps: 5, weightKg: 20, setType: "ACTIVE" })));
  await cache.setSyncState("last_sync_at", new Date(NOW - 3 * 3_600_000).toISOString());
  const logout = jest.fn(async () => undefined);
  const clear = jest.fn(async () => undefined);
  const session = createSession({
    auth: {
      login: async () => ({ displayName: "Test User" }), logout, authedFetch: async () => new Response("null", { status: 204 }),
      restore: async () => { if (o.offline) throw new Network(); return { displayName: o.name ?? "Test User" }; },
    },
    peekTokens: async () => ({ displayName: "Test User" }), now: () => NOW, demo: o.demo, openCache: async () => ({ cache, clear }),
  });
  const prefs = createMemoryPrefs(o.saved);
  prefs.set(WELCOME_SEEN_PREF, true); // a signed in user has been welcomed
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}>{o.connect ? <><ConnectScreen /><RemovedNotice /></> : null}<MoreScreen now={() => NOW} /></SessionProvider></PrefsProvider>);
  await screen.findByText("More");
  return { session, cache, prefs, logout, clear };
}

const color = (text: string): unknown => StyleSheet.flatten(screen.getByText(text).props.style).color;
const press = (name: string) => act(async () => { await fireEvent.press(screen.getByRole("button", { name })); });
const spyOpen = () => jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
const spyShare = () => jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction", activityType: undefined });

afterEach(() => { jest.restoreAllMocks(); delete process.env.EXPO_PUBLIC_THEME; });

it("shows the sections in the design's order, then the footer", async () => {
  await show();
  expect(screen.getAllByTestId(/^section-/).map((g) => g.props.testID)).toEqual(["section-Garmin", "section-Today", "section-Look", "section-Your data", "section-Help"]);
  const footer = within(screen.getByTestId("more-footer"));
  expect(footer.getByLabelText("iDo")).toBeTruthy(); // the wordmark
  for (const text of ["Free and open source", "MIT licence", "App version 1.2.3, build date 20 Dec 2026", "Not affiliated with Garmin", "Licences"]) expect(footer.getByText(text)).toBeTruthy();
  expect(screen.queryByText(/API key/)).toBeNull();
});

it("the footer's version line sits right under 'Free and open source' and falls back to a word", async () => {
  await show();
  const texts = within(screen.getByTestId("more-footer")).getAllByText(/./).map((n) => n.props.children);
  expect(texts.indexOf("App version 1.2.3, build date 20 Dec 2026")).toBe(texts.indexOf("Free and open source") + 1);
  expect(versionLine("1.0.0", undefined)).toBe("App version 1.0.0, build date unknown");
  expect(versionLine("1.0.0", "not a date")).toBe("App version 1.0.0, build date unknown");
  expect(versionLine(undefined, "2026-01-05T00:00:00Z")).toBe("App version unknown, build date 5 Jan 2026");
});

it("Garmin: the account, how it connects and the last sync", async () => {
  await show();
  for (const text of ["Test User", "Garmin sign-in", "Connected", "Last synced 3 h ago"]) expect(screen.getByText(text)).toBeTruthy();
});

it("Garmin: never shows an internal id as the account name", async () => {
  const uuid = "ed481f54-1b2c-4d3e-8f90-a1b2c3d4e5f6";
  await show({ name: uuid });
  expect(screen.getByText("Garmin account")).toBeTruthy();
  expect(screen.queryByText(new RegExp(uuid))).toBeNull();
});

it("Garmin: offline is said plainly", async () => {
  await show({ offline: true });
  expect(screen.getByText("Offline")).toBeTruthy();
  expect(screen.getByText("Showing the numbers saved on this phone.")).toBeTruthy();
});

it("Sync now says Syncing… and takes no second press", async () => {
  const { session } = await show();
  let done = (): void => undefined;
  const sync = jest.spyOn(session, "syncNow").mockReturnValue(new Promise<void>((resolve) => { done = resolve; }));
  await press("Sync now");
  expect(screen.getByRole("button", { name: "Syncing…" })).toBeDisabled();
  await fireEvent.press(screen.getByRole("button", { name: "Syncing…" }));
  expect(sync).toHaveBeenCalledTimes(1);
  await act(async () => { done(); });
  expect(screen.getByRole("button", { name: "Sync now" })).toBeEnabled();
});

it("a sync under way is shared, not started again", async () => {
  const { session } = await show();
  const first = session.syncNow();
  expect(session.syncNow()).toBe(first);
  await act(async () => { await first; });
});

it.each([
  ["Sign out", "Sign out of iDo?", "Sign out", /removes iDo's sign-in and saved history from this phone/],
  ["Delete my data", "Delete my data?", "Delete data", /removes iDo's saved history and Garmin connection from this phone/],
])("%s asks first: cancel does nothing", async (row, title, action, says) => {
  const { logout, clear } = await show();
  await press(row);
  expect(screen.getByText(title)).toBeTruthy();
  expect(screen.getByText(says)).toBeTruthy();
  expect(screen.getByText("Your data in Garmin will not be deleted.")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: action }).length).toBeGreaterThan(0);
  await press("Cancel");
  expect(screen.queryByText(title)).toBeNull();
  expect(logout).not.toHaveBeenCalled();
  expect(clear).not.toHaveBeenCalled();
});

it("Delete my data: the confirm clears, returns to sign-in, keeps the theme and says it is done", async () => {
  const saved = new Map([["theme", '"dark"']]);
  const { logout, clear } = await show({ connect: true, saved });
  await press("Delete my data");
  await press("Delete data");
  expect(logout).toHaveBeenCalledTimes(1);
  expect(clear).toHaveBeenCalledTimes(1);
  expect(await screen.findByText("Connect Garmin")).toBeTruthy();
  expect(screen.getByText("Deleted")).toBeTruthy();
  expect(saved.get("theme")).toBe('"dark"');
  await press("Close");
  expect(screen.queryByText("Deleted")).toBeNull();
});

it("Delete my data does not claim success when the history could not be deleted", async () => {
  const { clear } = await show({ connect: true });
  clear.mockRejectedValue(new Error("locked"));
  await press("Delete my data");
  await press("Delete data");
  expect(screen.queryByText("Deleted")).toBeNull();
  expect(screen.getByText("History not deleted")).toBeTruthy();
});

it("Sign out that cannot remove the sign-in stays connected and says so", async () => {
  const { logout } = await show();
  logout.mockRejectedValue(new Error("storage refused"));
  await press("Sign out");
  await act(async () => { await fireEvent.press(screen.getAllByRole("button", { name: "Sign out" }).at(-1)!); });
  expect(screen.getByText(/could not remove your sign-in, so you are still connected/)).toBeTruthy();
});

it("Look: the chosen theme is applied, kept, and System follows the phone again", async () => {
  const saved = new Map<string, string>();
  const { prefs } = await show({ saved });
  expect(screen.getAllByRole("radio").map((r) => r.props.accessibilityLabel)).toEqual(["System", "Light", "Dark"]);
  expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
  await fireEvent.press(screen.getByRole("radio", { name: "Dark" }));
  expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
  expect(color("More")).toBe(PALETTES.dark.text);
  expect(saved.get("theme")).toBe('"dark"');
  await fireEvent.press(screen.getByRole("radio", { name: "Light" }));
  expect(color("More")).toBe(PALETTES.light.text);
  await fireEvent.press(screen.getByRole("radio", { name: "System" }));
  expect(prefs.get(THEME_PREF)).toBe("system");
});

it("Look: EXPO_PUBLIC_THEME wins over the saved choice", async () => {
  process.env.EXPO_PUBLIC_THEME = "light";
  await show({ saved: new Map([["theme", '"dark"']]) });
  expect(color("More")).toBe(PALETTES.light.text);
});

it("Export previews what is included, then shares JSON with no sign-in", async () => {
  const share = spyShare();
  const { session, cache } = await show();
  await cache.setSyncState("access_token", "secret-token-value"); // not a sync key: it must not leave
  await press("Export my data");
  expect(screen.getByText(/2 days of health readings, 1 activities and 3 strength sets/)).toBeTruthy();
  expect(share).not.toHaveBeenCalled();
  await press("Export");
  const { title, message } = share.mock.calls[0]![0] as { title: string; message: string };
  expect(title).toBe("ido-export-2026-12-02.json");
  const data = JSON.parse(message);
  expect(data).toEqual({ app: "iDo", exportedAt: "2026-12-02T12:00:00.000Z", ...(await session.exportData()) });
  expect(data.dailySummaries).toHaveLength(2);
  expect(data.activities).toHaveLength(1);
  expect(data.strengthSessions[0].sets).toHaveLength(3);
  expect(data.syncState.last_sync_at).toBeTruthy();
  expect(message).not.toMatch(/token|secret|Test User/i);
});

it.each([
  ["too much to share", /too much data/],
  ["a failed share", /did not work/],
])("Export says so: %s", async (which, says) => {
  const share = jest.spyOn(Share, "share").mockRejectedValue(new Error("no"));
  const { cache } = await show();
  if (which === "too much to share") await cache.upsertActivities([{ id: 2, name: "x".repeat(EXPORT_LIMIT), startUtc: null, startLocal: "2026-12-01T09:00:00", type: null, durationSeconds: null, calories: null, avgHeartRate: null }]);
  await press("Export my data");
  await press("Export");
  expect(screen.getByText(says)).toBeTruthy();
  expect(share).toHaveBeenCalledTimes(which === "too much to share" ? 0 : 1);
});

it("Your data: where it lives, and a way to the relay explainer, with no relay detail of its own", async () => {
  await show();
  expect(screen.getByText("Your history stays on this phone.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "How the relay works" })).toBeTruthy();
  expect(screen.queryByText(/pass through our relay/)).toBeNull();
  expect(JSON.stringify(screen.toJSON())).not.toMatch(/workers\.dev/);
});

it.each([
  ["Send feedback", FEEDBACK_URL, "https://github.com/irfanbuild/ido/issues/new"],
  ["getido.app", SITE_URL, "https://getido.app"],
  ["Source on GitHub", REPO_URL, "https://github.com/irfanbuild/ido"],
  ["MIT licence", "https://github.com/irfanbuild/ido/blob/main/LICENSE", "https://github.com/irfanbuild/ido/blob/main/LICENSE"],
])("the %s link opens its address", async (name, url, literal) => {
  await show();
  const openURL = spyOpen();
  await fireEvent.press(screen.getByRole("link", { name }));
  expect(url).toBe(literal);
  expect(openURL).toHaveBeenCalledWith(literal);
});

it("Licences is in the footer only, closed until tapped", async () => {
  await show();
  const row = within(screen.getByTestId("more-footer")).getByRole("button", { name: "Licences" });
  expect(row).toBeCollapsed();
  expect(screen.queryByText("react-native-svg: MIT")).toBeNull();
  await fireEvent.press(row);
  expect(screen.getByRole("button", { name: "Licences" })).toBeExpanded();
  expect(screen.getByText("react-native-svg: MIT")).toBeTruthy();
});

it("the licence list names every dependency in package.json", () => {
  expect(LICENCES.map((l) => l.name)).toEqual(Object.keys(packageJson.dependencies).sort());
});

it.each([
  ["Home tiles", "/today-cards"],
  ["How iDo reads your data", "/how-ido-reads"],
  ["How the relay works", { pathname: "/how-ido-reads", params: { section: "web" } }],
])("%s opens its screen", async (name, path) => {
  const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
  await show();
  await fireEvent.press(screen.getByLabelText(name));
  expect(push).toHaveBeenCalledWith(path);
});

it("demo mode: one demo card, no sync, sign-out, delete or export", async () => {
  const share = spyShare();
  const { logout } = await show({ demo: true });
  expect(screen.getByText("You're looking at demo data.")).toBeTruthy();
  for (const text of ["Sync now", "Sign out", "Delete my data", "Connected", "Test User"]) expect(screen.queryByText(text)).toBeNull();
  expect(screen.getByRole("button", { name: "Export my data" })).toBeDisabled();
  expect(screen.getByText("Not for demo data: none of it is yours.")).toBeTruthy();
  await press("Connect Garmin");
  expect(screen.getByText("This is a demo build. Install the iDo app from getido.app to connect your Garmin.")).toBeTruthy();
  expect(logout).not.toHaveBeenCalled();
  expect(share).not.toHaveBeenCalled();
});

it.each([[390, "column"], [1280, "row"]])("at %i wide, Today and Look are a %s", async (width, direction) => {
  jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
  await show();
  expect(StyleSheet.flatten(screen.getByTestId("today-look").props.style).flexDirection ?? "column").toBe(direction);
});

it("the explainer says what the relay sees, and links to running your own", async () => {
  await render(<PrefsProvider prefs={createMemoryPrefs()}><ExplainerScreen /></PrefsProvider>);
  expect(screen.getByText(/keeps no logs or copies, but it sees your password and data in transit/)).toBeTruthy();
  const openURL = spyOpen();
  await fireEvent.press(screen.getByRole("link", { name: "Run your own relay" }));
  expect(openURL).toHaveBeenCalledWith(RELAY_HOWTO_URL);
});

it("on the web, export is off and says why", async () => {
  jest.replaceProperty(Platform, "OS", "web");
  await show();
  expect(screen.getByRole("button", { name: "Export my data" })).toBeDisabled();
  expect(screen.getByText("Export on the web comes soon. Use the app on your phone.")).toBeTruthy();
  expect(screen.getByText("Your history stays in this browser.")).toBeTruthy();
});

it("on the web, the demo's Connect Garmin goes to the real app", async () => {
  jest.replaceProperty(Platform, "OS", "web");
  const openURL = spyOpen();
  await show({ demo: true });
  await press("Connect Garmin");
  expect(openURL).toHaveBeenCalledWith(SITE_URL);
  expect(screen.queryByText(/This is a demo build/)).toBeNull();
});

const shown = () => act(async () => { await fireEvent(screen.getByTestId("confirm-modal"), "show"); });

it("the dialog moves the screen reader to Cancel", async () => {
  const focus = jest.spyOn(AccessibilityInfo, "sendAccessibilityEvent").mockImplementation(() => undefined);
  await show();
  await press("Delete my data");
  await shown();
  expect(focus).toHaveBeenCalledWith(expect.anything(), "focus");
});

it("on the web, closing the dialog gives the focus back to the row that opened it", async () => {
  jest.replaceProperty(Platform, "OS", "web");
  const row = { focus: jest.fn() };
  Object.assign(globalThis, { document: { activeElement: row } });
  try {
    await show();
    await press("Delete my data");
    expect(row.focus).not.toHaveBeenCalled();
    await press("Cancel");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect(row.focus).toHaveBeenCalledTimes(1);
  } finally { delete (globalThis as { document?: unknown }).document; }
});

it.each([["web", 1], [undefined, 0]])("the explainer opened with section %s scrolls %i times to On the web", async (section, times) => {
  mockParams = section ? { section } : {};
  const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: (o: unknown) => void }, "scrollTo").mockImplementation(() => undefined);
  scrollTo.mockClear();
  await render(<PrefsProvider prefs={createMemoryPrefs()}><ExplainerScreen /></PrefsProvider>);
  await fireEvent(screen.getByTestId("part-On the web"), "layout", { nativeEvent: { layout: { y: 500 } } });
  expect(scrollTo).toHaveBeenCalledTimes(times);
  if (times) expect(scrollTo).toHaveBeenCalledWith({ y: 492, animated: false });
});
