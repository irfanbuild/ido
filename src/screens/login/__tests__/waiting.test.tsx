// A wait never looks dead: each step has words and a spinner, and a slow one says so.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { InvalidCredentials, NotSignedIn } from "../../../garmin/auth/index.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { WELCOME_SEEN_PREF } from "../../../prefs/welcome.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession, type AuthPort } from "../../../session/session.ts";
import { ConnectScreen } from "../ConnectScreen.tsx";
import { SLOW_MS, VERY_SLOW_MS } from "../ui.tsx";

const SLOW = "This can take a minute.";
const VERY_SLOW = "Still working. Garmin can be slow; keep this open.";
const never = <T,>(): Promise<T> => new Promise<T>(() => undefined);
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

async function app(auth: Partial<AuthPort>, openCache = async () => ({ cache: new MemoryCache(), clear: async () => undefined })) {
  const prefs = createMemoryPrefs(new Map());
  prefs.set(WELCOME_SEEN_PREF, true);
  const session = createSession({
    auth: { login: never, connectKey: never, restore: async () => { throw new NotSignedIn(); }, logout: async () => undefined, authedFetch: never, ...auth },
    peekTokens: async () => null, now: () => Date.parse("2026-12-02T12:00:00Z"), syncDays: 1, openCache,
  });
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><ConnectScreen /></SessionProvider></PrefsProvider>);
  await pass(0);
}
const signIn = async () => {
  await fireEvent.changeText(screen.getByLabelText("Garmin email"), "me@example.com");
  await fireEvent.changeText(screen.getByLabelText("Garmin password"), "pw");
  await fireEvent.press(screen.getByText("Sign in"));
  await pass(0);
};
const slowLines = async (first = SLOW) => {
  expect(screen.queryByText(first)).toBeNull();
  // The live region is already there, empty, so its words are announced when they come.
  expect(screen.getByTestId("slow-line").props.accessibilityLiveRegion).toBe("polite");
  await pass(SLOW_MS);
  expect(screen.getByText(first)).toBeTruthy();
  await pass(VERY_SLOW_MS - SLOW_MS);
  expect(screen.getByText(VERY_SLOW)).toBeTruthy();
};

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

it("says it is signing in, then that it is slow", async () => {
  await app({});
  await signIn();
  const button = screen.getByRole("button", { name: "Signing in to Garmin…" });
  expect(button).toBeDisabled();
  expect(button.props.accessibilityState).toMatchObject({ busy: true });
  await slowLines();
});

it("says it is checking the key", async () => {
  await app({});
  await fireEvent.press(screen.getByText("Use a Personal API key instead"));
  await fireEvent.changeText(screen.getByLabelText("Personal API key"), "made-up-key");
  await fireEvent.press(screen.getByText("Connect"));
  await pass(0);
  expect(screen.getByRole("button", { name: "Checking your key…" })).toBeDisabled();
  await slowLines();
});

it("names the code check, then the account, and starts the clock again for each", async () => {
  let taken: () => void = () => undefined;
  await app({ login: async (_c, getCode) => { await getCode?.(); await new Promise<void>((r) => { taken = r; }); return { displayName: "T" }; } }, never);
  await signIn();
  await fireEvent.changeText(screen.getByLabelText("Verification code"), "123456");
  await fireEvent.press(screen.getByText("Verify"));
  await pass(SLOW_MS);
  expect(screen.getByRole("button", { name: "Checking your code…" })).toBeDisabled();
  expect(screen.getByText(SLOW)).toBeTruthy();
  await act(async () => { taken(); });
  expect(screen.getByRole("button", { name: "Getting your account…" })).toBeDisabled();
  await slowLines();
});

it("returns to the form, not a frozen button, when the saved history cannot be opened", async () => {
  await app({ login: async () => ({ displayName: "T" }) }, async () => { throw new Error("no storage"); });
  await signIn();
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.getByLabelText("Garmin email")).toBeTruthy();
});

it("hands over to Today when Garmin accepts: no waiting screen of its own (the wait is on Today, see fetching.test)", async () => {
  await app({ login: async () => ({ displayName: "T" }) });
  await signIn();
  expect(screen.queryByLabelText("Garmin email")).toBeNull();
  expect(screen.queryByText("Fetching your recent days…")).toBeNull();
  expect(screen.queryByTestId("slow-line")).toBeNull();
});

it("is never blank while the app opens", async () => {
  await app({ restore: never });
  expect(screen.getByText("Opening iDo…")).toBeTruthy();
  await slowLines();
});

it("starts the clock again after a failed sign-in, and leaves no slow line behind", async () => {
  let tries = 0;
  await app({ login: async () => { tries += 1; if (tries === 1) { await new Promise<void>((r) => { setTimeout(r, SLOW_MS + 1000); }); throw new InvalidCredentials(); } return never(); } });
  await signIn();
  await pass(SLOW_MS);
  expect(screen.getByText(SLOW)).toBeTruthy();
  await pass(1000);
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.queryByText(SLOW)).toBeNull();
  await signIn();
  expect(screen.queryByText(SLOW)).toBeNull();
  await pass(SLOW_MS - 100);
  expect(screen.queryByText(SLOW)).toBeNull();
  await pass(100);
  expect(screen.getByText(SLOW)).toBeTruthy();
});

it("lets a long button label wrap instead of running out of the button", async () => {
  await app({});
  await signIn();
  const label = screen.getByText("Signing in to Garmin…");
  expect(label).toHaveStyle({ flexShrink: 1, textAlign: "center" });
});
