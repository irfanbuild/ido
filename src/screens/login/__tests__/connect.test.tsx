// The connect screen over a real session with a fake auth module: what a person sees at each step.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Dimensions } from "react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { Blocked, InvalidCredentials, MfaInvalid, NotSignedIn } from "../../../garmin/auth/index.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { WELCOME_SEEN_PREF } from "../../../prefs/welcome.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession, type AuthPort } from "../../../session/session.ts";
import { TodayScreen } from "../../today/TodayScreen.tsx";
import { ConnectScreen } from "../ConnectScreen.tsx";

async function app(auth: Partial<AuthPort>, { welcomeSeen = true, saved = new Map<string, string>() } = {}) {
  const prefs = createMemoryPrefs(saved);
  if (welcomeSeen) prefs.set(WELCOME_SEEN_PREF, true);
  const cache = new MemoryCache();
  const session = createSession({
    auth: { login: async () => ({ displayName: "Test User" }), restore: async () => { throw new NotSignedIn(); }, logout: async () => undefined, authedFetch: async () => new Response("null", { status: 204 }), ...auth },
    peekTokens: async () => null, now: () => Date.parse("2026-12-02T12:00:00Z"), syncDays: 1,
    openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><ConnectScreen /><TodayScreen /></SessionProvider></PrefsProvider>);
  return { session };
}
const fill = async (user: string) => {
  await fireEvent.changeText(screen.getByLabelText("Garmin email"), user);
  await fireEvent.changeText(screen.getByLabelText("Garmin password"), "pw");
};

it("shows the form, not a blank screen, when restore fails", async () => {
  await app({});
  expect(await screen.findByText("Connect Garmin")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each([
  ["invalid credentials", new InvalidCredentials(), /username or password/],
  ["a refused route", new Blocked(), /Try again later/],
])("shows the message for %s", async (_n, error, text) => {
  await app({ login: async () => { throw error; } });
  await screen.findByText("Connect Garmin");
  await fill("me@example.com");
  await fireEvent.press(screen.getByText("Sign in"));
  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  expect(screen.getByLabelText("Garmin email")).toBeTruthy(); // the form is back, no retry loop
});

it("asks for the MFA code, syncs, and shows the connected screen", async () => {
  let code = "";
  await app({ login: async (_c, getCode) => { code = (await getCode?.()) ?? ""; return { displayName: "Test User" }; } });
  await screen.findByText("Connect Garmin");
  await fill("me@example.com");
  await fireEvent.press(screen.getByText("Sign in"));
  await fireEvent.changeText(await screen.findByLabelText("Verification code"), "123456");
  await act(async () => { await fireEvent.press(screen.getByText("Verify")); });
  expect(await screen.findByTestId("today-scroll")).toBeTruthy();
  expect(code).toBe("123456");
});

it("opens Today as soon as Garmin accepts, with the first sync's progress on it, never a waiting screen", async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  await app({ authedFetch: async () => { await gate; return new Response(null, { status: 204 }); } });
  await screen.findByText("Connect Garmin");
  await fill("me@example.com");
  await fireEvent.press(screen.getByText("Sign in"));
  expect(await screen.findByTestId("today-scroll")).toBeTruthy();
  expect(screen.queryByText("Connect Garmin")).toBeNull();
  expect(screen.getByRole("header", { name: "Fetching your data" })).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "0 of 1 days" })).toBeTruthy();
  for (const label of ["Sleep, heart, stress and steps", "Workouts"]) expect(screen.getByLabelText(new RegExp(`^${label}:`))).toBeTruthy();
  expect(screen.getAllByTestId("day-waiting")).toHaveLength(1); // a one day first sync: one card
  expect(screen.queryByText("Fetching your recent days…")).toBeNull();
  release();
  expect(await screen.findByText("Up to date", {}, { timeout: 5000 })).toBeTruthy();
  expect(screen.queryByRole("header", { name: "Fetching your data" })).toBeNull();
});

it("never renders a UUID display name", async () => {
  const uuid = "ed481f54-1b2c-4d3e-8f90-a1b2c3d4e5f6";
  await app({ restore: async () => ({ displayName: uuid }) });
  expect(await screen.findByTestId("today-scroll")).toBeTruthy();
  expect(screen.queryByText(new RegExp(uuid))).toBeNull();
  expect(screen.queryByText(/Connected as/)).toBeNull();
});

const pager = () => screen.getByTestId("welcome-pager");
const swipeTo = async (page: number) => {
  await fireEvent(pager(), "momentumScrollEnd", { nativeEvent: { contentOffset: { x: page * Dimensions.get("window").width, y: 0 } } });
};

it("welcomes a new user with three screens, by Next or swipe, once", async () => {
  const saved = new Map<string, string>();
  await app({}, { welcomeSeen: false, saved });
  expect(await screen.findByText("Your Garmin data, made clear")).toBeTruthy();
  expect(screen.queryByText("Against your own usual")).toBeNull(); // only the page in view is read out
  await fireEvent.press(screen.getByText("Next"));
  expect(screen.getByText("Against your own usual")).toBeTruthy();
  await swipeTo(2);
  expect(screen.getByText("Private by design")).toBeTruthy();
  expect(screen.getByText(/goes from this phone to Garmin only/)).toBeTruthy();
  expect(screen.getByLabelText("Page 3 of 3")).toBeTruthy();
  expect(saved.has("welcomeSeen")).toBe(false);
  await fireEvent.press(screen.getByText("Get started"));
  expect(screen.getByText("Connect Garmin")).toBeTruthy();
  expect(saved.get("welcomeSeen")).toBe("true");
});

it("Skip goes to the form and the welcome does not come back", async () => {
  const saved = new Map<string, string>();
  await app({}, { welcomeSeen: false, saved });
  await fireEvent.press(await screen.findByText("Skip"));
  expect(screen.getByText("Connect Garmin")).toBeTruthy();
  await screen.unmount();
  await app({}, { welcomeSeen: false, saved });
  expect(await screen.findByText("Connect Garmin")).toBeTruthy();
  expect(screen.queryByText("Skip")).toBeNull();
});

it("locks the form while signing in, and Sign in needs both fields", async () => {
  let calls = 0;
  await app({ login: () => { calls += 1; return new Promise(() => undefined); } });
  await screen.findByText("Connect Garmin");
  expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
  await fill("  me@example.com ");
  await fireEvent(screen.getByLabelText("Garmin password"), "submitEditing"); // the keyboard's Done
  expect(screen.getByRole("button", { name: "Signing in to Garmin…" })).toBeDisabled();
  await fireEvent(screen.getByLabelText("Garmin password"), "submitEditing");
  expect(calls).toBe(1);
});

it("shows and hides the password, with autofill hints", async () => {
  await app({});
  await screen.findByText("Connect Garmin");
  const field = () => screen.getByLabelText("Garmin password").props;
  expect(screen.getByLabelText("Garmin email").props).toMatchObject({ autoComplete: "username", textContentType: "username" });
  expect(field()).toMatchObject({ autoComplete: "password", textContentType: "password", secureTextEntry: true, keyboardType: "default" });
  await fireEvent.press(screen.getByRole("button", { name: "Show password" }));
  expect(field()).toMatchObject({ secureTextEntry: false, keyboardType: "visible-password" }); // so the keyboard does not learn it
  await fireEvent.press(screen.getByRole("button", { name: "Hide password" }));
  expect(field()).toMatchObject({ secureTextEntry: true, keyboardType: "default" });
});

it("keeps the code screen while the code is checked, then explains a wrong one with the password gone", async () => {
  let fail: () => void = () => undefined;
  await app({ login: async (_c, getCode) => { await getCode?.(); await new Promise<void>((r) => { fail = r; }); throw new MfaInvalid(); } });
  await screen.findByText("Connect Garmin");
  await fill("me@example.com");
  await fireEvent.press(screen.getByText("Sign in"));
  const field = await screen.findByLabelText("Verification code");
  expect(field.props).toMatchObject({ keyboardType: "number-pad", autoComplete: "one-time-code" });
  await fireEvent.changeText(field, "000000");
  await fireEvent.press(screen.getByText("Verify"));
  expect(screen.getByRole("button", { name: "Checking your code…" })).toBeDisabled();
  await act(async () => { fail(); });
  expect(await screen.findByRole("alert")).toHaveTextContent(/verification code/);
  expect(screen.getByLabelText("Garmin email").props.value).toBe("me@example.com");
  expect(screen.getByLabelText("Garmin password").props.value).toBe("");
});
