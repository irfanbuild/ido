// The second way in: the link on the sign-in screen, the key form, its errors, and what the screens say
// once connected with a key. Over a real session with a fake auth module.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { InvalidCredentials, KeyRefusedForNow, MalformedKey, NotSignedIn } from "../../../garmin/auth/index.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { WELCOME_SEEN_PREF } from "../../../prefs/welcome.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession, type AuthPort } from "../../../session/session.ts";
import { blank } from "../../../today/__tests__/helpers.ts";
import { MoreScreen } from "../../more/MoreScreen.tsx";
import { KEY_SETS_TEXT, ProgressScreen } from "../../progress/ProgressScreen.tsx";
import { TodayCardsScreen } from "../../todayCards/TodayCardsScreen.tsx";
import { ConnectScreen } from "../ConnectScreen.tsx";
import { KEY_SETTINGS_URL } from "../KeyForm.tsx";

const NOW = Date.parse("2026-12-02T12:00:00Z");
const KEY = "made-up-personal-key-0123456789";

async function app(auth: Partial<AuthPort>, extra: React.ReactNode = null) {
  const prefs = createMemoryPrefs(new Map());
  prefs.set(WELCOME_SEEN_PREF, true);
  const cache = new MemoryCache();
  await cache.upsertDailySummary(blank("2026-12-01"));
  await cache.upsertActivities([{ id: 1, name: null, startUtc: "2026-12-01T07:00:00Z", startLocal: "2026-12-01T09:00:00", type: "strength_training", durationSeconds: 60, calories: 1, avgHeartRate: null }]);
  const session = createSession({
    auth: {
      login: async () => ({ displayName: "T" }), restore: async () => { throw new NotSignedIn(); }, logout: async () => undefined,
      connectKey: async () => ({ displayName: "Key user" }), authedFetch: async () => new Response(null, { status: 204 }), ...auth,
    },
    peekTokens: async () => null, now: () => NOW, syncDays: 1, clock: { now: () => 0, sleep: async () => undefined },
    openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><ConnectScreen />{extra}</SessionProvider></PrefsProvider>);
  return { session };
}
const press = (name: string) => act(async () => { await fireEvent.press(screen.getByRole("button", { name })); });
const openForm = async () => {
  await screen.findByText("Connect Garmin");
  await press("Use a Personal API key instead");
};

it("offers the key as a second way, with one masked field and the link to Garmin, and back", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  await app({});
  await openForm();
  expect(screen.getByText("Create one in Garmin Connect on the web: Settings, Personal API. iDo keeps the key on this phone.")).toBeTruthy();
  expect(screen.getByLabelText("Personal API key").props.secureTextEntry).toBe(true);
  expect(screen.queryByLabelText("Garmin password")).toBeNull();
  expect(screen.getByRole("button", { name: "Connect" }).props.accessibilityState).toMatchObject({ disabled: true });
  await fireEvent.press(screen.getByRole("link", { name: "Open the key page in Garmin Connect" }));
  expect(open).toHaveBeenCalledWith(KEY_SETTINGS_URL);
  await press("Sign in with your Garmin email instead");
  expect(screen.getByLabelText("Garmin password")).toBeTruthy();
  open.mockRestore();
});

it("shows a refused key on the key form, and drops that message with the other form", async () => {
  const sent: string[] = [];
  await app({ connectKey: async (k) => { sent.push(k); throw new InvalidCredentials("key"); } });
  await openForm();
  await fireEvent.changeText(screen.getByLabelText("Personal API key"), `  ${KEY} `);
  await press("Connect");
  expect(await screen.findByRole("alert")).toHaveTextContent(/did not accept that Personal API key/);
  expect(screen.queryByText(new RegExp(KEY))).toBeNull();
  expect(sent).toEqual([KEY]);
  await press("Sign in with your Garmin email instead");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("a key that stopped working opens on the key form and says so", async () => {
  await app({ restore: async () => { throw new NotSignedIn("key"); } });
  expect(await screen.findByRole("alert")).toHaveTextContent(/no longer accepts your Personal API key/);
  expect(screen.getByLabelText("Personal API key")).toBeTruthy();
});

it("words a value that is not a key, and a key refused for now, plainly", async () => {
  await app({ restore: async () => { throw new KeyRefusedForNow(); }, connectKey: async () => { throw new MalformedKey(); } });
  expect(await screen.findByRole("alert")).toHaveTextContent("Garmin refused your Personal API key for now. Try again later, or create a new key if it keeps happening.");
  await fireEvent.changeText(screen.getByLabelText("Personal API key"), "nope");
  await press("Connect");
  expect(await screen.findByRole("alert")).toHaveTextContent("That does not look like a Personal API key. Copy it again from Garmin Connect.");
});

it("connected with a key, More names it and Sign out says the key goes", async () => {
  const logout = jest.fn(async () => undefined);
  await app({ logout }, <MoreScreen now={() => NOW} />);
  await openForm();
  await fireEvent.changeText(screen.getByLabelText("Personal API key"), KEY);
  await press("Connect");
  expect(await screen.findByText("Personal API key")).toBeTruthy();
  expect(screen.queryByText("Garmin sign-in")).toBeNull();
  await press("Sign out");
  expect(screen.getByText(/Signing out removes your Personal API key/)).toBeTruthy();
});

it("says what a key cannot show, in Home tiles and on Progress", async () => {
  const restore = async () => ({ displayName: "Key user", method: "personalKey" as const });
  await app({ restore }, <><TodayCardsScreen /><ProgressScreen now={() => NOW} /></>);
  expect(await screen.findByText("Needs Garmin sign-in")).toBeTruthy();
  expect(screen.getByRole("switch", { name: "Training Readiness, Needs Garmin sign-in" }).props.disabled).toBe(true);
  expect(await screen.findByText("Strength sets need Garmin sign-in")).toBeTruthy();
  expect(screen.getByText(KEY_SETS_TEXT)).toBeTruthy();
  expect(await screen.findByText("1 session")).toBeTruthy();
  expect(screen.queryByText("Weekly volume")).toBeNull();
  expect(screen.queryByText("Your lifts")).toBeNull();
});

it("with the Garmin sign-in none of that shows", async () => {
  await app({ restore: async () => ({ displayName: "T" }) }, <><TodayCardsScreen /><ProgressScreen now={() => NOW} /></>);
  expect(await screen.findByText("1 session")).toBeTruthy();
  expect(screen.queryByText("Needs Garmin sign-in")).toBeNull();
  expect(screen.queryByText("Strength sets need Garmin sign-in")).toBeNull();
});
