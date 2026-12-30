// The detail screen over a real session and an in-memory cache.
import { fireEvent, render, screen } from "@testing-library/react-native";
import { MemoryCache } from "../../../cache/index.ts";
import { addDays } from "../../../garmin/data/dates.ts";
import type { DailySummary } from "../../../garmin/data/types.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { blank, flatDays, FLAT, NOW, TODAY } from "../../../today/__tests__/helpers.ts";
import type { DetailKey } from "../../../today/index.ts";
import { NOTHING_STANDS_OUT, SignalScreen } from "../SignalScreen.tsx";

async function show(signal: DetailKey, summaries: DailySummary[]) {
  const cache = new MemoryCache();
  for (const s of summaries) await cache.upsertDailySummary(s);
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: () => NOW, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<SessionProvider session={session}><SignalScreen signal={signal} now={() => NOW} /></SessionProvider>);
}
const days = [...flatDays(TODAY), { ...blank(TODAY), ...FLAT, hrvLastNightAvg: 44 }];

it("shows what changed against the usual, with a 7 day chart and period tabs", async () => {
  await show("hrv", days);
  expect(await screen.findByText("4 ms well below your usual")).toBeTruthy();
  expect(screen.getByText("Usual range 48–52")).toBeTruthy();
  expect(screen.getByText(/^Shaded: your typical range, day by day\./)).toBeTruthy();
  expect(screen.getByText(NOTHING_STANDS_OUT)).toBeTruthy();
  expect(screen.queryByText("What you can influence")).toBeNull();
  expect(screen.getByLabelText(/^HRV status, last 7 days: 7 days with data, from 44 to 50\. Latest 44 on .* Against your typical range at the time: 1 day under, 0 above\./)).toBeTruthy();
  await fireEvent.press(screen.getByRole("tab", { name: "4 Weeks" }));
  expect(screen.getByLabelText(/^HRV status, last 4 weeks: 15 days with data/)).toBeTruthy();
  expect(screen.getByLabelText("Back")).toBeTruthy();
});

it("shades the usual in the muted colour; only the line and the points carry the status", async () => {
  await show("hrv", days);
  await screen.findByText("4 ms well below your usual");
  const band = screen.getByTestId("usual-band", { includeHiddenElements: true });
  const point = screen.getByTestId("selected-point", { includeHiddenElements: true });
  expect(band.props.fill).not.toEqual(point.props.fill);
});

it("without history it says so calmly", async () => {
  await show("sleep", [{ ...blank(addDays(TODAY, -1)), steps: 10 }]);
  expect(await screen.findByText(/^Not enough history yet\./)).toBeTruthy();
});
