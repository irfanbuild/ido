import { addDays } from "../../garmin/data/dates.ts";
import type { DailySummary } from "../../garmin/data/types.ts";
import { associationsFor, MIN_GROUP_DAYS, type FactorKey, type OutcomeKey } from "../associations.ts";
import { detailFor, detailKeyOf, mostOff } from "../detail.ts";
import { evaluateToday } from "../rules.ts";
import { blank, FLAT, NOW, TODAY } from "./helpers.ts";

const NONE: ReadonlySet<string> = new Set();
// 29 flat days ending today, asleep at 11 pm. `change` gets how many days back a day is.
const month = (change: (back: number) => Partial<DailySummary> = () => ({})): DailySummary[] =>
  Array.from({ length: 29 }, (_, i) => 28 - i).map((back) => {
    const date = addDays(TODAY, -back);
    return { ...blank(date), ...FLAT, sleepStartLocal: `${addDays(date, -1)}T23:00:00`, ...change(back) };
  });
const some = (back: number): boolean => back % 4 === 0; // 7 of the 28 days

type Change = (back: number) => Partial<DailySummary>;
// Every outcome on its worse side, on the days a factor picks out (every fourth day).
const OUTCOMES: [OutcomeKey, Partial<DailySummary>, string][] = [
  ["hrv", { hrvLastNightAvg: 40 }, "lower HRV"],
  ["restingHeartRate", { restingHeartRate: 62 }, "a higher resting heart rate"],
  ["sleep", { sleepSeconds: 6 * 3600 }, "shorter nights"],
  ["bodyBattery", { bodyBatteryHigh: 60 }, "a lower Body Battery"],
  ["stress", { avgStress: 45 }, "higher stress"],
  ["steps", { steps: 5000 }, "fewer steps"],
];
const lateNight = (back: number): Partial<DailySummary> => ({ sleepStartLocal: `${addDays(TODAY, -back)}T00:30:00` });
const dayBeforeSome: ReadonlySet<string> = new Set(Array.from({ length: 7 }, (_, i) => addDays(TODAY, -(i * 4 + 1))));
// What puts a day in each factor's group: the night ending on it, or something the day before.
const FACTORS: Record<FactorKey, { words: string; on: Change; strength: ReadonlySet<string> }> = {
  lateBed: { words: "a bedtime past 11:20 pm", on: (b) => (some(b) ? lateNight(b) : {}), strength: NONE },
  shortSleep: { words: "a night under 6h 40m", on: (b) => (some(b) ? { sleepSeconds: 5 * 3600 } : {}), strength: NONE },
  highStress: { words: "a higher stress day", on: (b) => (some(b - 1) ? { avgStress: 45 } : {}), strength: NONE },
  strength: { words: "a strength session", on: () => ({}), strength: dayBeforeSome },
  steps: { words: "more than 9,000 steps", on: (b) => (some(b - 1) ? { steps: 14000 } : {}), strength: NONE },
};
const RESTATES: Partial<Record<FactorKey, OutcomeKey>> = { shortSleep: "sleep", highStress: "stress", steps: "steps" };
const PAIRINGS = OUTCOMES.flatMap(([key, worse, words]) => (Object.keys(FACTORS) as FactorKey[]).filter((f) => RESTATES[f] !== key).map((factor) => [key, factor, worse, words] as const));

it.each(PAIRINGS)("%s by %s", (key, factor, worse, words) => {
  const f = FACTORS[factor];
  const found = associationsFor(key, month((b) => ({ ...f.on(b), ...(some(b) ? worse : {}) })), f.strength, TODAY);
  expect(found.map((a) => [a.factor, a.text])).toEqual([[factor, `Days after ${f.words} came with ${words}.`]]);
  if (key === "steps" && (factor === "strength" || factor === "highStress")) expect(found[0]!.influence).toBeNull();
});

it("late bedtimes come with a step to try", () => {
  const days = month((b) => (some(b) ? { ...lateNight(b), hrvLastNightAvg: 44 } : {}));
  expect(associationsFor("hrv", days, NONE, TODAY)[0]).toMatchObject({ direction: "lower", difference: -6, influence: "Try being in bed by 11:00 pm, your usual bedtime." });
});

it("never advises a bedtime later than the one it calls late, when bedtimes drift", () => {
  // In bed 10:30 pm two weeks ago, 11:40 pm in the last two weeks, four low HRV nights at 12:30 am.
  const days = month((b) => (b >= 1 && b <= 4 ? { ...lateNight(b), hrvLastNightAvg: 40 } : { sleepStartLocal: `${addDays(TODAY, -b - 1)}T${b >= 14 ? "22:30" : "23:40"}:00` }));
  const hrv = detailFor("hrv", days, NONE, NOW)!;
  expect(hrv.associations[0]!.text).toBe("Days after a bedtime past 11:25 pm came with lower HRV.");
  expect(hrv.influence).toBe("Try being in bed by 11:25 pm.");
});

it("rounds a capped bedtime down to 5 minutes", () => {
  // In bed 11:03 pm most nights, so late is after 11:23 pm; the last fortnight's usual is 11:40 pm.
  const days = month((b) => (b >= 1 && b <= 4 ? { ...lateNight(b), hrvLastNightAvg: 40 } : { sleepStartLocal: `${addDays(TODAY, -b - 1)}T${b >= 14 ? "22:26" : "23:40"}:00` }));
  const hrv = detailFor("hrv", days, NONE, NOW)!;
  expect(hrv.associations[0]!.text).toBe("Days after a bedtime past 11:23 pm came with lower HRV.");
  expect(hrv.influence).toBe("Try being in bed by 11:20 pm.");
});

it.each([["charge", { bodyBatteryHigh: null }, { bodyBatteryHigh: 40 }], ["stress", { avgStress: null }, { avgStress: 80 }]] as const)("%s: a running today stays out of the pattern when yesterday has no value", (key, missing, partial) => {
  // Three late nights with a worse value; today's part number would be the fourth.
  const worse = key === "charge" ? { bodyBatteryHigh: 60 } : { avgStress: 45 };
  const days = month((b) => (b === 0 ? { ...lateNight(b), ...partial } : b === 1 ? missing : b % 4 === 0 && b <= 12 ? { ...lateNight(b), ...worse } : {}));
  const detail = detailFor(key, days, NONE, NOW)!;
  expect(detail).toMatchObject({ day: addDays(TODAY, -1), value: null, associations: [] });
  expect(detail.points.at(-1)!.date).toBe(addDays(TODAY, -1));
});

it("a strength session gives steps no advice, and other outcomes advice that fits the direction", () => {
  const better = associationsFor("hrv", month((b) => (some(b) ? { hrvLastNightAvg: 55 } : {})), dayBeforeSome, TODAY);
  expect(better[0]).toMatchObject({ text: "Days after a strength session came with higher HRV.", influence: "Keeping strength sessions in your week is worth trying." });
  const worse = associationsFor("stress", month((b) => (some(b) ? { avgStress: 40 } : {})), dayBeforeSome, TODAY);
  expect(worse[0]!.influence).toBe("After a strength session, an easier day is worth trying.");
  for (const steps of [5000, 12000]) expect(associationsFor("steps", month((b) => (some(b) ? { steps } : {})), dayBeforeSome, TODAY)[0]!.influence).toBeNull();
});

it("leaves a running today out of the stress median", () => {
  // Stress 40 is the usual of the full days; today's part number would pull the usual down to 35.
  const days = month((b) => ({ avgStress: b === 0 ? 5 : b <= 14 ? 40 : 30, ...(b <= 13 ? { hrvLastNightAvg: 44 } : {}) }));
  expect(associationsFor("hrv", days, NONE, TODAY).map((a) => a.factor)).toEqual(["highStress"]);
  expect(associationsFor("hrv", days, NONE, TODAY, null, TODAY)).toEqual([]);
});

it("leaves a running today out of the steps median", () => {
  const days = month((b) => ({ steps: b === 0 ? 100 : b <= 13 ? 8000 : 10500, ...(b >= 13 ? { hrvLastNightAvg: 44 } : {}) }));
  expect(associationsFor("hrv", days, NONE, TODAY).map((a) => a.factor)).toEqual(["steps"]);
  expect(associationsFor("hrv", days, NONE, TODAY, null, TODAY)).toEqual([]);
});

it("a late night that is also a short one is said once", () => {
  const days = month((b) => (some(b) ? { ...lateNight(b), sleepSeconds: 5 * 3600, hrvLastNightAvg: 44 } : {}));
  expect(associationsFor("hrv", days, NONE, TODAY).map((a) => a.factor)).toEqual(["lateBed"]);
});

it("needs enough days in each group", () => {
  const late = (n: number) => month((b) => (b < n ? { sleepStartLocal: `${addDays(TODAY, -b)}T00:30:00`, hrvLastNightAvg: 40 } : {}));
  expect(associationsFor("hrv", late(MIN_GROUP_DAYS - 1), NONE, TODAY)).toEqual([]);
  expect(associationsFor("hrv", late(MIN_GROUP_DAYS), NONE, TODAY)).toHaveLength(1);
});

it("needs a difference of at least the signal's minimum half-width", () => {
  const late = (hrv: number) => month((b) => (some(b) ? { sleepStartLocal: `${addDays(TODAY, -b)}T00:30:00`, hrvLastNightAvg: hrv } : {}));
  expect(associationsFor("hrv", late(48.5), NONE, TODAY)).toEqual([]);
  expect(associationsFor("hrv", late(48), NONE, TODAY)).toHaveLength(1);
});

it("looks at the last 28 days only, gives at most two, and never says caused", () => {
  const old = month((b) => (b >= 28 ? { sleepStartLocal: `${addDays(TODAY, -b)}T00:30:00`, hrvLastNightAvg: 10 } : {}));
  expect(associationsFor("hrv", old, NONE, TODAY)).toEqual([]);
  const strength = new Set(Array.from({ length: 7 }, (_, i) => addDays(TODAY, -(i * 4 + 1))));
  const all = month((b) => (some(b) ? { sleepStartLocal: `${addDays(TODAY, -b)}T00:30:00`, hrvLastNightAvg: 40 } : some(b - 1) ? { avgStress: 45, steps: 14000 } : {}));
  const found = associationsFor("hrv", all, strength, TODAY);
  expect(found).toHaveLength(2);
  for (const a of found) expect(a.text).toMatch(/^Days after .* came with .*\.$/);
  expect(found.map((a) => a.text).join(" ")).not.toMatch(/caus|because|—/i);
});

it("detail: the value and band come from the Today rules, and steps have an average but no band", () => {
  const days = month((b) => (b === 0 ? { hrvLastNightAvg: 40, steps: 2000 } : {}));
  const hrv = detailFor("hrv", days, NONE, NOW)!;
  expect(hrv).toMatchObject({ value: 40, delta: "8 ms well below your typical range (48–52)", reason: "A short night, stress or a hard session often does this.", level: "bad", band: { low: 48, high: 52 }, day: TODAY });
  expect(hrv.points).toHaveLength(90);
  expect(detailFor("stress", days, NONE, NOW)!).toMatchObject({ day: addDays(TODAY, -1), unit: "avg yesterday", delta: "Within your typical range (27–33)", reason: "Today's is still building.", notes: [] });
  expect(detailFor("steps", days, NONE, NOW)!).toMatchObject({ band: null, average: 8000, delta: "6,000 below your 14-day average (8,000)" });
});

it("most off signal is measured in half-widths, and HRV when nothing is off", () => {
  expect(mostOff(evaluateToday(month(), NOW))).toBe("hrv");
  expect(mostOff(evaluateToday(month((b) => (b === 0 ? { hrvLastNightAvg: 45, restingHeartRate: 72 } : {})), NOW))).toBe("rhr");
  expect(detailKeyOf("bodyBattery")).toBe("charge");
});
