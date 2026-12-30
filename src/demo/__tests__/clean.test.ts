// EXPO_PUBLIC_DEMO_CLEAN hides the Demo label, and only in a demo build.
import { isDemoClean, showDemoLabel } from "../clean.ts";

afterEach(() => { delete process.env.EXPO_PUBLIC_DEMO; delete process.env.EXPO_PUBLIC_DEMO_CLEAN; });

it("shows the label for made-up data by default", () => {
  expect(isDemoClean()).toBe(false);
  expect(showDemoLabel(true)).toBe(true);
  expect(showDemoLabel(undefined)).toBe(false);
  expect(showDemoLabel(false)).toBe(false);
});

it("hides it with both flags", () => {
  process.env.EXPO_PUBLIC_DEMO = "1";
  process.env.EXPO_PUBLIC_DEMO_CLEAN = "1";
  expect(isDemoClean()).toBe(true);
  expect(showDemoLabel(true)).toBe(false);
});

it("means nothing without EXPO_PUBLIC_DEMO=1", () => {
  process.env.EXPO_PUBLIC_DEMO_CLEAN = "1";
  expect(isDemoClean()).toBe(false);
  expect(showDemoLabel(true)).toBe(true);
});
