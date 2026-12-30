// The browser build's words, on every screen the app opens before and after sign in: one short plain line
// about the relay by each form, a way to the explainer, and the relay's address nowhere.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { InvalidCredentials, NotSignedIn } from "../../../garmin/auth/index.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { WELCOME_SEEN_PREF } from "../../../prefs/welcome.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { RELAY_URL } from "../../../web/relayUrl.ts";
import { Explainer } from "../../more/ExplainerScreen.tsx";
import { ConnectScreen } from "../ConnectScreen.tsx";
import { KeyForm } from "../KeyForm.tsx";
import { SignInForm } from "../SignInForm.tsx";
import { Welcome, WelcomeAside } from "../Welcome.tsx";

// The web words, as the browser build resolves them.
jest.mock("../../../platform/words", () => jest.requireActual("../../../platform/words.web.ts"));

const HOST = new URL(RELAY_URL).host;
const LINE = "Sign-in and your data pass through iDo's relay, which keeps no logs or copies.";
const KEY_LINE = "Your key and your data pass through iDo's relay, which keeps no logs or copies.";
// Every word a screen holds, spoken labels and hints included.
const everything = (): string => JSON.stringify(screen.toJSON());
const clean = (): void => { expect(everything()).not.toContain(HOST); expect(everything()).not.toMatch(/workers\.dev/); };

async function connect(welcomeSeen = true) {
  const prefs = createMemoryPrefs(new Map());
  if (welcomeSeen) prefs.set(WELCOME_SEEN_PREF, true);
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => { throw new NotSignedIn(); }, logout: async () => undefined, authedFetch: async () => new Response(null, { status: 204 }) },
    peekTokens: async () => null, now: () => 0, openCache: async () => ({ cache: new MemoryCache(), clear: async () => undefined }),
  });
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><ConnectScreen /></SessionProvider></PrefsProvider>);
}

it("the sign in form has one relay line and no address", async () => {
  await render(<SignInForm email="" password="" onEmail={() => undefined} onPassword={() => undefined} onSubmit={() => undefined} onAbout={() => undefined} />);
  expect(screen.getAllByText(/relay/i)).toHaveLength(2); // the line, and the "How the relay works" link
  expect(screen.getByText(LINE)).toBeTruthy();
  expect(screen.getByText("iDo signs in to Garmin, then loads your last 90 days.")).toBeTruthy();
  clean();
});

it("the key form has one relay line and no address", async () => {
  await render(<KeyForm value="" onValue={() => undefined} onSubmit={() => undefined} onUsePassword={() => undefined} onAbout={() => undefined} />);
  expect(screen.getByText(KEY_LINE)).toBeTruthy();
  expect(screen.getAllByText(/relay/i)).toHaveLength(2);
  clean();
});

it("the welcome screens say nothing about the relay", async () => {
  await render(<PrefsProvider prefs={createMemoryPrefs(new Map())}><Welcome onDone={() => undefined} /></PrefsProvider>);
  expect(screen.queryByText(/relay/i)).toBeNull();
  clean();
  await screen.unmount();
  await render(<PrefsProvider prefs={createMemoryPrefs(new Map())}><WelcomeAside /></PrefsProvider>);
  expect(screen.queryByText(/relay/i)).toBeNull();
  clean();
});

it("How the relay works opens the explainer at the web part from the form, and Back returns to the form with what was typed", async () => {
  await connect();
  await fireEvent.changeText(await screen.findByLabelText("Garmin email"), "me@example.com");
  await act(async () => { await fireEvent.press(screen.getByRole("link", { name: "How the relay works" })); });
  expect(screen.getByRole("header", { name: "How iDo reads your data" })).toBeTruthy();
  expect(screen.getByRole("header", { name: "On the web" })).toBeTruthy();
  clean(); // the explainer explains the relay and still never gives its address
  await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Back" })); });
  expect(screen.getByLabelText("Garmin email").props.value).toBe("me@example.com");
});

it("the explainer is the one place that says what the relay sees", async () => {
  await render(<PrefsProvider prefs={createMemoryPrefs(new Map())}><Explainer section="web" onBack={() => undefined} /></PrefsProvider>);
  expect(screen.getByText(/keeps no logs or copies, but it sees your password and data in transit/)).toBeTruthy();
  clean();
});

it("a sign in that fails behind How the relay works ends the read: the form and its error are there at once", async () => {
  let fail: () => void = () => undefined;
  const prefs = createMemoryPrefs(new Map());
  prefs.set(WELCOME_SEEN_PREF, true);
  const session = createSession({
    auth: {
      login: () => new Promise((_resolve, reject) => { fail = () => reject(new InvalidCredentials()); }),
      restore: async () => { throw new NotSignedIn(); }, logout: async () => undefined, authedFetch: async () => new Response(null, { status: 204 }),
    },
    peekTokens: async () => null, now: () => 0, openCache: async () => ({ cache: new MemoryCache(), clear: async () => undefined }),
  });
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><ConnectScreen /></SessionProvider></PrefsProvider>);
  await fireEvent.changeText(await screen.findByLabelText("Garmin email"), "me@example.com");
  await fireEvent.changeText(screen.getByLabelText("Garmin password"), "pw");
  await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Sign in" })); });
  await act(async () => { await fireEvent.press(screen.getByRole("link", { name: "How the relay works" })); });
  expect(screen.getByRole("header", { name: "How iDo reads your data" })).toBeTruthy();
  await act(async () => { fail(); });
  expect(screen.queryByRole("header", { name: "How iDo reads your data" })).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent(/username or password/);
});

it("the explainer does not come back over a later step: the code sent, then the same state again", async () => {
  let fail: () => void = () => undefined;
  let proceed: () => void = () => undefined;
  const prefs = createMemoryPrefs(new Map());
  prefs.set(WELCOME_SEEN_PREF, true);
  const session = createSession({
    auth: {
      login: async (_c, getCode) => { await new Promise<void>((r) => { proceed = r; }); await getCode?.(); await new Promise<void>((_r, reject) => { fail = () => reject(new InvalidCredentials()); }); return { displayName: "T" }; },
      restore: async () => { throw new NotSignedIn(); }, logout: async () => undefined, authedFetch: async () => new Response(null, { status: 204 }),
    },
    peekTokens: async () => null, now: () => 0, openCache: async () => ({ cache: new MemoryCache(), clear: async () => undefined }),
  });
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><ConnectScreen /></SessionProvider></PrefsProvider>);
  await fireEvent.changeText(await screen.findByLabelText("Garmin email"), "me@example.com");
  await fireEvent.changeText(screen.getByLabelText("Garmin password"), "pw");
  await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Sign in" })); });
  await act(async () => { await fireEvent.press(screen.getByRole("link", { name: "How the relay works" })); }); // read while Garmin is asked
  await act(async () => { proceed(); await new Promise((r) => setTimeout(r, 0)); }); // Garmin asks for a code
  expect(screen.queryByRole("header", { name: "How iDo reads your data" })).toBeNull();
  await fireEvent.changeText(screen.getByLabelText("Verification code"), "123456");
  await act(async () => { await fireEvent.press(screen.getByText("Verify")); });
  expect(screen.getByRole("button", { name: "Checking your code…" })).toBeTruthy();
  expect(screen.queryByRole("header", { name: "How iDo reads your data" })).toBeNull();
  await act(async () => { fail(); });
  expect(screen.getByRole("alert")).toHaveTextContent(/username or password/);
  expect(screen.queryByRole("header", { name: "How iDo reads your data" })).toBeNull();
});
