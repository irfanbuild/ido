// The Streak tile's line: what is left to the nearest badge.
import { addDays } from "../../garmin/data/dates.ts";
import type { StrengthSession } from "../../garmin/data/types.ts";
import { nearBadge, STEADY_PENDING } from "../index.ts";

const TODAY = "2026-12-02"; // a Wednesday; this week's Monday is 30 November
const on = (date: string, i: number): StrengthSession => ({
  activity: { id: i, name: null, startUtc: `${date}T17:00:00Z`, startLocal: `${date}T19:00:00`, type: "strength_training", durationSeconds: 1800, calories: 200, avgHeartRate: null },
  sets: [{ activityId: i, order: 0, exerciseKey: "SQUAT/BARBELL_BACK_SQUAT", reps: 8, weightKg: 60, setType: "ACTIVE" }],
});
// `weeks` full weeks before this one with 3 sessions each, then `now` sessions from this Monday.
const history = (weeks: number, now: number): StrengthSession[] => {
  const dates = Array.from({ length: weeks }, (_, w) => [0, 2, 4].map((d) => addDays("2026-11-30", -7 * (weeks - w) + d))).flat();
  return [...dates, ...[0, 1, 2].slice(0, now).map((d) => addDays("2026-11-30", d))].map(on);
};

it("says nothing when no badge is close", () => {
  expect(nearBadge(history(1, 1), TODAY)).toBeNull();
  expect(nearBadge([], TODAY)).toBeNull();
});
it("counts the sessions to Ten sessions once a week's worth or less is left", () => {
  expect(nearBadge(history(2, 1), TODAY)).toBe("3 sessions from Ten sessions");
  expect(nearBadge(history(3, 0), TODAY)).toBe("1 session from Ten sessions");
});
it("names Steady when this week decides it", () => {
  expect(nearBadge(history(7, 2), TODAY)).toBe("1 session from Steady");
  expect(nearBadge(history(7, 3), TODAY)).toBe(STEADY_PENDING);
});
it("leaves Steady out when this week cannot reach it", () => {
  expect(nearBadge(history(7, 0), "2026-12-06")).toBeNull(); // Sunday: one day, three sessions to go
});
it("does not count Steady before 7 weeks are behind", () => {
  expect(nearBadge(history(6, 2), TODAY)).toBeNull();
});
