// The detail header: the value, the verdict in the status colour, the range under it in grey, one header to a reader.
import { render, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { MemoryCache } from "../../../cache/index.ts";
import type { DailySummary } from "../../../garmin/data/types.ts";
import { SessionProvider } from "../../../session/provider.tsx";
import { createSession } from "../../../session/session.ts";
import { blank, flatDays, FLAT, NOW, TODAY } from "../../../today/__tests__/helpers.ts";
import type { DetailKey } from "../../../today/index.ts";
import { PALETTES } from "../../tokens.ts";
import { SignalScreen } from "../SignalScreen.tsx";

async function show(signal: DetailKey, summaries: DailySummary[], demo = false) {
  const cache = new MemoryCache();
  for (const s of summaries) await cache.upsertDailySummary(s);
  const session = createSession({
    auth: { login: async () => ({ displayName: "T" }), restore: async () => ({ displayName: "T" }), logout: async () => undefined, authedFetch: async () => new Response("null") },
    peekTokens: async () => null, now: () => NOW, demo, openCache: async () => ({ cache, clear: async () => undefined }),
  });
  await render(<SessionProvider session={session}><SignalScreen signal={signal} now={() => NOW} /></SessionProvider>);
}
const hrv = (last: number): DailySummary[] => [...flatDays(TODAY), { ...blank(TODAY), ...FLAT, hrvLastNightAvg: last }];
const light = PALETTES.light;
const style = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as never) as { color?: string; fontSize?: number };

afterEach(() => { delete process.env.EXPO_PUBLIC_DEMO; delete process.env.EXPO_PUBLIC_DEMO_CLEAN; });

it("puts the verdict and the range on two lines, the verdict in the status colour and the range in grey", async () => {
  await show("hrv", hrv(44));
  const verdict = await screen.findByText("4 ms well below your usual");
  const range = screen.getByText("Usual range 48–52");
  expect(verdict).not.toBe(range);
  expect(style(verdict).color).toBe(light.bad);
  expect(style(range).color).toBe(light.muted);
  expect(style(range).fontSize!).toBeLessThan(style(verdict).fontSize!);
  // The long sentence is no longer in the header (the chart's average line keeps its own).
  expect(within(screen.getByTestId("detail-header")).queryByText(/your typical range/)).toBeNull();
});

it("a value within its usual says so in green", async () => {
  await show("hrv", hrv(50));
  expect(style(await screen.findByText("Within your usual")).color).toBe(light.good);
  expect(style(screen.getByText("Usual range 48–52")).color).toBe(light.muted);
});

it("reads as one header to a screen reader: title, value, verdict, range, reason, day", async () => {
  await show("hrv", hrv(44));
  await screen.findByText("4 ms well below your usual");
  const header = screen.getByTestId("detail-header");
  expect(header.props.accessibilityLabel).toBe("HRV status. 44 ms. 4 ms well below your usual. Usual range 48–52. A short night, stress or a hard session often does this. Wed 2 Dec");
});

it("steps: the gap to the average, and the average on its own line", async () => {
  await show("steps", [...flatDays(TODAY), { ...blank(TODAY), ...FLAT, steps: 1000 }]);
  await screen.findAllByText(/^14-day average /);
  const lines = within(screen.getByTestId("detail-header")).getAllByText(/^14-day average /);
  expect(lines.length).toBeGreaterThan(0);
  expect(style(lines[0]!).color).toBe(light.muted);
  expect(screen.getByText(/ your average$/)).toBeTruthy();
});

describe("EXPO_PUBLIC_DEMO_CLEAN", () => {
  it("shows the Demo label in a demo build", async () => {
    await show("hrv", hrv(44), true);
    await screen.findByText("4 ms well below your usual");
    expect(screen.getByText("Demo")).toBeTruthy();
  });
  it("hides it, and nothing else, with EXPO_PUBLIC_DEMO=1 and EXPO_PUBLIC_DEMO_CLEAN=1", async () => {
    process.env.EXPO_PUBLIC_DEMO = "1";
    process.env.EXPO_PUBLIC_DEMO_CLEAN = "1";
    await show("hrv", hrv(44), true);
    expect(await screen.findByText("4 ms well below your usual")).toBeTruthy();
    expect(screen.queryByText("Demo")).toBeNull();
    expect(screen.getByText("Usual range 48–52")).toBeTruthy();
  });
});
