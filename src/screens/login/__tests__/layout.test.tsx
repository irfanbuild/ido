// The connect flow on a phone (390), a tablet (768) and a wide window (1280).
import { render, screen } from "@testing-library/react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { NotSignedIn } from "../../../garmin/auth/index.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { WELCOME_SEEN_PREF } from "../../../prefs/welcome.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { ConnectScreen } from "../ConnectScreen.tsx";

async function at(width: number, welcomeSeen = false, saved = new Map<string, string>(), fontScale = 1) {
  jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width, height: 800, scale: 1, fontScale });
  const prefs = createMemoryPrefs(saved);
  if (welcomeSeen) prefs.set(WELCOME_SEEN_PREF, true);
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => { throw new NotSignedIn(); }, logout: async () => undefined, authedFetch: async () => new Response(null, { status: 204 }) },
    peekTokens: async () => null, now: () => 0,
    openCache: async () => ({ cache: new MemoryCache(), clear: async () => undefined }),
  });
  await render(<PrefsProvider prefs={prefs}><SessionProvider session={session}><ConnectScreen /></SessionProvider></PrefsProvider>);
}
afterEach(() => { jest.restoreAllMocks(); });

it("shows the three points beside the form on a wide window, with no pager", async () => {
  await at(1280);
  expect(await screen.findByTestId("connect-panes")).toBeTruthy();
  expect(screen.queryByTestId("welcome-pager")).toBeNull();
  expect(screen.getByLabelText("iDo")).toBeTruthy();
  for (const title of ["Your Garmin data, made clear", "Against your own usual", "Private by design"]) expect(screen.getByText(title)).toBeTruthy();
  expect(screen.getByTestId("connect-panel")).toHaveStyle({ width: 420 });
  expect(screen.getByLabelText("Garmin email")).toBeTruthy();
});

it("keeps the pager on a phone, then the form over the whole width", async () => {
  await at(390);
  expect(await screen.findByTestId("welcome-pager")).toBeTruthy();
  expect(screen.getByTestId("welcome-column")).not.toHaveStyle({ width: 480 });
  await screen.unmount();
  await at(390, true);
  expect(await screen.findByLabelText("Garmin email")).toBeTruthy();
  expect(screen.queryByTestId("connect-panes")).toBeNull();
  expect(screen.queryByTestId("connect-column")).toBeNull();
});

it("centres one column between the two", async () => {
  await at(768);
  expect(await screen.findByTestId("welcome-column")).toHaveStyle({ width: 480 });
  await screen.unmount();
  await at(768, true);
  expect(await screen.findByTestId("connect-column")).toHaveStyle({ maxWidth: 480 });
  expect(screen.queryByTestId("connect-panes")).toBeNull();
});

it("counts the welcome as seen on a wide window, so turning to portrait keeps the form", async () => {
  const saved = new Map<string, string>();
  await at(1280, false, saved);
  expect(await screen.findByTestId("connect-panes")).toBeTruthy();
  expect(saved.get("welcomeSeen")).toBe("true");
  await screen.unmount();
  await at(768, false, saved);
  expect(await screen.findByLabelText("Garmin email")).toBeTruthy();
  expect(screen.queryByTestId("welcome-pager")).toBeNull();
});

it("keeps the form on a narrow phone with large text", async () => {
  await at(320, true, new Map(), 2);
  expect(await screen.findByLabelText("Garmin email")).toBeTruthy();
  expect(screen.getByText("Sign in")).toHaveStyle({ flexShrink: 1 });
});
