// EXPO_PUBLIC_DEMO_CLEAN hides the Demo chip on Today, and the day chips stay.
import { render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { MemoryCache } from "../../../cache/index.ts";
import { createMemoryPrefs } from "../../../prefs/prefs.ts";
import { PrefsProvider } from "../../../prefs/provider.tsx";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { blank, flatDays, FLAT, NOW, TODAY } from "../../../today/__tests__/helpers.ts";
import { TodayScreen } from "../TodayScreen.tsx";

function Defaults({ children }: { children: React.ReactNode }) {
  const [prefs] = useState(() => createMemoryPrefs());
  return <PrefsProvider prefs={prefs}>{children}</PrefsProvider>;
}
async function show() {
  const cache = new MemoryCache();
  for (const s of [...flatDays(TODAY), { ...blank(TODAY), ...FLAT }]) await cache.upsertDailySummary(s);
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => ({ displayName: "T" }), now: () => NOW, demo: true,
    demoDays: { names: ["All clear"], apply: async () => undefined }, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<Defaults><SessionProvider session={session}><TodayScreen now={() => NOW} /></SessionProvider></Defaults>);
}
afterEach(() => { delete process.env.EXPO_PUBLIC_DEMO; delete process.env.EXPO_PUBLIC_DEMO_CLEAN; });

it("shows the Demo chip in a demo build", async () => {
  await show();
  expect(await screen.findByText("All clear")).toBeTruthy();
  expect(screen.getByText("Demo")).toBeTruthy();
});

it("hides the Demo chip when clean, and keeps the day chips and the sync button", async () => {
  process.env.EXPO_PUBLIC_DEMO = "1";
  process.env.EXPO_PUBLIC_DEMO_CLEAN = "1";
  await show();
  expect(await screen.findByText("All clear")).toBeTruthy();
  expect(screen.queryByText("Demo")).toBeNull();
  expect(screen.getByLabelText("Sync")).toBeTruthy();
});
