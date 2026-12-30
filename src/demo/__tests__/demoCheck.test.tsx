// Headless check for Reviewers: `pnpm demo:check`. Renders the whole app in demo mode through
// expo-router, with the network stubbed to fail, visits each tab, prints the visible text of each
// screen and asserts it. Tickets 004 and 005 add their screens to the TABS list below.
import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import RootLayout from "../../../app/_layout.tsx";
import TabsLayout from "../../../app/(tabs)/_layout.tsx";
import Today from "../../../app/(tabs)/index.tsx";
import Progress from "../../../app/(tabs)/progress.tsx";
import More from "../../../app/(tabs)/more.tsx";
import Badges from "../../../app/badges.tsx";
import Day from "../../../app/day.tsx";
import BadgeDetail from "../../../app/badge/[key].tsx";
import Lift from "../../../app/lift/[name].tsx";
import Signal from "../../../app/signal/[key].tsx";
import TodayCards from "../../../app/today-cards.tsx";
import { DEMO_DAY_NAMES } from "../data.ts";

// Every visible string of the rendered tree, in order.
function visibleText(): string[] {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (typeof node === "string") { out.push(node); return; }
    if (typeof node !== "object" || node === null) return;
    const n = node as { type?: string; props?: Record<string, unknown>; children?: unknown[] };
    if (n.props?.["aria-hidden"] === true || n.props?.accessibilityElementsHidden === true) return;
    for (const c of n.children ?? []) walk(c);
  };
  walk(screen.toJSON());
  return out;
}

const TABS: { name: string; expect: string[] }[] = [
  { name: "Home", expect: [] }, // see DAYS below: Home is checked once per demo day
  { name: "Progress", expect: ["Progress", "Build strength", "Month", "3 months", "3-week streak", "2 of 5 badges earned", "Your weekly volume is up 66%.", "36 sessions", "Weekly volume", "Insight", "Overhead press has stayed at 30 kg for 26 sessions.", "Your lifts", "Top set weight", "60 → 75 kg", "Up 25%", "40 → 50 kg", "30 → 30 kg", "Steady · 0%", "45 → 60 kg", "PR · +33%", "80 → 95 kg", "PR · +19%"] },
  { name: "More", expect: ["More", "Garmin", "You're looking at demo data.", "Connect Garmin", "Home tiles", "Theme", "System", "Light", "Dark", "Your data", "Export my data", "Send feedback", "How iDo reads your data", "Free and open source", "getido.app", "Source on GitHub", "MIT licence", "Not affiliated with Garmin", "Licences"] },
];

const STREAK = ["Streak", "3", "1 session from Steady"]; // the nearest badge, not the card line
// Two badges earned, three in progress.
const BADGES = ["Badges", "2 of 5 earned", "Ten sessions", "Earned", "28 Sep", "Fifty sessions", "36 / 50 sessions", "72%", "Steady", "6 / 7 weeks", "86%", "Volume doubled", "1.66× / 2× first week", "83%", "First PR", "18 Sep", "Last 8 weeks", "30 Nov", "Met", "Not met"];

// What each demo day must show on Home: the headline (first), the rings, the focus, then the tiles.
const TILES = ["My Day", "Streak", "HRV status", "Resting heart rate", "Steps"];
const DAYS: Record<string, string[]> = {
  "Recovery low": ["Take it gently today.", "4 of 5 signals are off your usual.", "Today's Focus", "Keep training easy.", "See what changed", "Sleep", "Body Battery", "Stress", "45", "41", "32 well below typical", "36", "6 ms well below your typical range (42–50)", "65", "5 bpm well above your typical range (52–60)", "1,920", "6,280 below your 14-day average (8,200)"],
  "Mostly steady": ["Mostly steady today.", "1 of 5 signals is off your usual.", "A normal session is fine.", "40", "2 ms below your typical range (42–50)"],
  "All clear": ["Your body is ready.", "5 of 5 signals are in your usual or better.", "Good day to push.", "47", "Within typical"],
};

// Each detail screen on the "Recovery low" day: its value, its delta and what it came with.
const SIGNALS: Record<string, string[]> = {
  sleep: ["Sleep", "8h 20m", "Days after a bedtime past 11:20 pm came with shorter nights."],
  charge: ["Body Battery", "45", "Days after a bedtime past 11:20 pm came with a lower Body Battery."],
  stress: ["Stress", "41", "Days after a bedtime past 11:20 pm came with higher stress."],
  hrv: ["HRV status", "36", "6 ms well below your usual", "Usual range 42–50", "A short night, stress or a hard session often does this.", "Days after a bedtime past 11:20 pm came with lower HRV.", "What you can influence", "Try being in bed by 11:00 pm, your usual bedtime."],
  rhr: ["Resting heart rate", "65", "Days after a bedtime past 11:20 pm came with a higher resting heart rate."],
  steps: ["Steps", "1,920", "Days after a bedtime past 11:20 pm came with fewer steps."],
};

beforeAll(() => {
  process.env.EXPO_PUBLIC_DEMO = "1";
  jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-02T12:00:00Z")); // the demo data ends on this day
  jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network is stubbed to fail in the demo check"));
});
afterAll(() => { delete process.env.EXPO_PUBLIC_DEMO; jest.restoreAllMocks(); });

it("renders the app in demo mode with no network and shows each tab", async () => {
  await renderRouter({ _layout: RootLayout, "(tabs)/_layout": TabsLayout, "(tabs)/index": Today, "(tabs)/progress": Progress, "(tabs)/more": More, badges: Badges, day: Day, "badge/[key]": BadgeDetail, "lift/[name]": Lift, "signal/[key]": Signal, "today-cards": TodayCards }, { initialUrl: "/" });
  await screen.findByLabelText("Demo mode: made-up data, no Garmin account.");
  // The avatar goes to More, where the profile and settings are.
  await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Profile and settings" })); });
  expect(screen).toHavePathname("/more");
  await act(async () => { await fireEvent.press(screen.getAllByText("Home")[0]!); });
  for (const tab of TABS) {
    // The tab bar buttons carry the tab titles; Home is the start tab.
    if (tab.name !== "Home") await act(async () => { await fireEvent.press(screen.getAllByText(tab.name)[0]!); });
    if (tab.name === "Home") {
      for (const day of DEMO_DAY_NAMES) {
        await act(async () => { await fireEvent.press(screen.getByText(day)); });
        await screen.findByText(DAYS[day]![0]!);
        const lines = visibleText();
        console.log(`--- Home, demo day "${day}" ---\n${lines.join("\n")}`);
        for (const line of DAYS[day]!) expect(lines).toContain(line);
        for (const title of TILES) expect(lines).toContain(title);
        expect(lines).not.toContain("HRV"); // Sleep, Body Battery and Stress tiles are off: each ring is said once
        expect(lines.filter((l) => l === "Body Battery" || l === "Stress")).toHaveLength(2);
        expect(lines).not.toContain("Training Readiness"); // the demo has none, so no tile
        expect(lines).not.toContain("Some tiles appear when Garmin has the data. Settings lists them all."); // only readiness is missing
        expect(lines).not.toContain("No data");
        expect(lines).toContain("Demo");
        expect(lines.join(" ")).not.toMatch(/\bnormal range|under normal|above normal/);
        expect(lines).toContain("Strength training"); // the demo Wednesday session, by its type
        expect(lines).not.toContain("Wednesday");
        expect(lines.join(" ")).not.toMatch(/Connecting the dots|Disconnect/);
      }
    }
    const text = visibleText();
    if (tab.name !== "Home") console.log(`--- ${tab.name} ---\n${text.join("\n")}`);
    for (const line of tab.expect) expect(text).toContain(line);
    if (tab.name === "Progress") {
      expect(screen.getByLabelText(/^Weekly volume in tonnes: .*2026-09-07 5\.8, .*2026-11-23 9\.6, /)).toBeTruthy();
      // Each lift with its own status.
      for (const lift of [/, 60 to 75 kilograms, Up 25%$/, /, 40 to 50 kilograms, Up 25%$/, /, 30 to 30 kilograms, Steady · 0%$/, /, 45 to 60 kilograms, PR · \+33%$/, /, 80 to 95 kilograms, PR · \+19%$/]) expect(screen.getByLabelText(lift)).toBeTruthy();
    }
    if (tab.name === "Progress") {
      await screen.findByText("Your weekly volume is up 66%.");
      // A lift card opens the lift, and Back returns.
      await act(async () => { await fireEvent.press(screen.getByRole("button", { name: /^Barbell row, / })); });
      await screen.findByText("Sessions");
      expect(screen).toHavePathname("/lift/ROW~BARBELL_ROW");
      const lines = visibleText();
      const detail = lines.slice(lines.lastIndexOf("‹ Progress"));
      console.log(`--- Lift ---\n${detail.join("\n")}`);
      for (const line of ["Barbell row", "50 kg", "Up 25%", "Started at 40 kg", "Top set weight", "No usual range yet"]) expect(detail).toContain(line);
      await act(async () => { await fireEvent.press(screen.getByLabelText("Back")); });
      expect(screen).toHavePathname("/progress");
    }
    if (tab.name === "More") expect(text.join(" ")).not.toMatch(/Sign out|Delete my data|Sync now/);
    expect(text).toContain("Home");
    expect(text).toContain("Progress");
    if (tab.name !== "More") expect(text.join(" ")).not.toMatch(/sign in|Connect Garmin/i);
  }
  // The My Day tile opens the day's activities; the Streak tile opens Badges, and Back returns.
  await act(async () => { await fireEvent.press(screen.getAllByText("Home")[0]!); });
  await act(async () => { await fireEvent.press(screen.getByLabelText(/^My Day\./)); });
  await screen.findByText("Strength training");
  expect(screen).toHavePathname("/day");
  await act(async () => { await fireEvent.press(screen.getByLabelText("Back")); });
  const withStreak = visibleText();
  for (const line of STREAK) expect(withStreak).toContain(line);
  await act(async () => { await fireEvent.press(screen.getByLabelText(/^Streak\. 3 week streak\./)); });
  await screen.findByText("36 / 50 sessions");
  expect(screen).toHavePathname("/badges");
  const lines = visibleText();
  console.log(`--- Badges ---\n${lines.join("\n")}`);
  for (const line of BADGES) expect(lines).toContain(line);
  // A badge row opens the badge, with its projection.
  await act(async () => { await fireEvent.press(screen.getByRole("button", { name: /^Fifty sessions/ })); });
  await screen.findByText("On track");
  expect(screen).toHavePathname("/badge/fifty");
  const badge = visibleText();
  const story = badge.slice(badge.lastIndexOf("‹ Badges"));
  console.log(`--- Badge ---\n${story.join("\n")}`);
  for (const line of ["Fifty sessions", "Log 50 strength workouts.", "36 of 50 sessions", "72%"]) expect(story).toContain(line);
  expect(story.some((l) => /^At your pace of .* around \d+ \w+\.$/.test(l))).toBe(true);
  await act(async () => { await fireEvent.press(screen.getAllByLabelText("Back").at(-1)!); });
  expect(screen).toHavePathname("/badges");
  await act(async () => { await fireEvent.press(screen.getByLabelText("Back")); });
  expect(screen).toHavePathname("/");
  // And so does the row on Progress.
  await act(async () => { await fireEvent.press(screen.getAllByText("Progress")[0]!); });
  await act(async () => { await fireEvent.press(screen.getByLabelText("Badges, 2 of 5 badges earned, 3-week streak")); });
  expect(screen).toHavePathname("/badges");
  await act(async () => { await fireEvent.press(screen.getByLabelText("Back")); });
  // Home again, on the recovery low day: "See what changed" opens the most off signal, then each detail screen.
  await act(async () => { await fireEvent.press(screen.getAllByText("Home")[0]!); });
  await act(async () => { await fireEvent.press(screen.getByText(DEMO_DAY_NAMES[0]!)); });
  await screen.findByText(DAYS[DEMO_DAY_NAMES[0]!]![0]!);
  await act(async () => { await fireEvent.press(screen.getByText("See what changed")); });
  await screen.findByText("What it came with");
  expect(screen).toHavePathname("/signal/charge"); // Body Battery is the furthest off, in half-widths
  await act(async () => { await fireEvent.press(screen.getByLabelText("Back")); });
  expect(screen).toHavePathname("/");
  for (const [key, expected] of Object.entries(SIGNALS)) {
    await act(async () => { router.push(`/signal/${key}`); });
    await screen.findByText("What it came with");
    const lines = visibleText();
    const detail = lines.slice(lines.lastIndexOf("‹ Back"));
    console.log(`--- /signal/${key} ---\n${detail.join("\n")}`);
    for (const line of expected) expect(detail).toContain(line);
    await act(async () => { router.back(); });
  }
  // Home tiles, from More: switch Sleep on, move it above Steps, and Home shows it there.
  await act(async () => { await fireEvent.press(screen.getAllByText("More")[0]!); });
  await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Home tiles" })); });
  expect(screen).toHavePathname("/today-cards");
  await act(async () => { await fireEvent(screen.getByRole("switch", { name: "Sleep" }), "valueChange", true); });
  for (let i = 0; i < 2; i++) await act(async () => { await fireEvent.press(screen.getByRole("button", { name: "Move Sleep up" })); });
  const cardsScreen = visibleText();
  console.log(`--- Home tiles ---\n${cardsScreen.slice(cardsScreen.lastIndexOf("‹ Back")).join("\n")}`);
  await act(async () => { await fireEvent.press(screen.getByLabelText("Back")); });
  await act(async () => { await fireEvent.press(screen.getAllByText("Home")[0]!); });
  const order = screen.getAllByTestId(/^tile-(?!row)/).map((n) => String(n.props.testID).slice(5));
  console.log(`--- Home, reordered ---\n${order.join("\n")}`);
  expect(order).toEqual(["activity", "streak", "hrv", "rhr", "sleep", "steps"]);
  expect(fetch).not.toHaveBeenCalled();
});
