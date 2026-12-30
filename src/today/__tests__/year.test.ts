// A seeded year of five independent, normally distributed signals: the SD rule (not the floor) decides,
// so all clear should be the most common verdict and recovery low rare.
import type { DailySummary } from "../../garmin/data/types.ts";
import { addDays } from "../../garmin/data/dates.ts";
import { evaluateToday, MIN_HALF_WIDTH, type VerdictKind } from "../rules.ts";
import { blank } from "./helpers.ts";

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rand = mulberry32(20261202);
const normal = (): number => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

const START = "2025-01-01", DAYS = 365 + 14;
// Spread of each signal: at least 3 times its minimum half-width.
const SD = { hrv: 3 * MIN_HALF_WIDTH.hrv, rhr: 3 * MIN_HALF_WIDTH.restingHeartRate, sleep: 3 * MIN_HALF_WIDTH.sleep, bb: 3 * MIN_HALF_WIDTH.bodyBattery, stress: 3 * MIN_HALF_WIDTH.stress };

it("365 days: all clear is the most common verdict at 55 to 72 percent, recovery low is under 3 percent", () => {
  const summaries: DailySummary[] = Array.from({ length: DAYS }, (_, i) => ({
    ...blank(addDays(START, i)), steps: 8000, hrvLastNightAvg: 50 + SD.hrv * normal(), restingHeartRate: 55 + SD.rhr * normal(),
    sleepSeconds: 60 * (420 + SD.sleep * normal()), bodyBatteryHigh: 80 + SD.bb * normal(), avgStress: 30 + SD.stress * normal(),
  }));
  const counts: Record<VerdictKind, number> = { clear: 0, steady: 0, low: 0, insufficient: 0 };
  for (let i = 14; i < DAYS; i++) {
    const date = addDays(START, i);
    const v = evaluateToday(summaries.filter((s) => s.date <= date), Date.parse(`${date}T12:00:00Z`))!;
    counts[v.verdict.kind]++;
  }
  const pct = (k: VerdictKind): number => (100 * counts[k]) / 365;
  console.log(`synthetic year: all clear ${pct("clear").toFixed(1)}%, mostly steady ${pct("steady").toFixed(1)}%, recovery low ${pct("low").toFixed(1)}%`);
  expect(counts.insufficient).toBe(0);
  expect(counts.clear).toBeGreaterThan(counts.steady);
  expect(pct("clear")).toBeGreaterThanOrEqual(55);
  expect(pct("clear")).toBeLessThanOrEqual(72);
  expect(pct("low")).toBeLessThan(3);
});
