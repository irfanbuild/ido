import type { StrengthSession } from "../../garmin/data/types.ts";
import { addDays } from "../../garmin/data/dates.ts";

let nextId = 10_000;
// One session with a single working set. `kg` of 10 reps; the same weight every time never makes a PR.
export function plain(date: string, time = "18:00:00", kg = 40, reps = 10): StrengthSession {
  const id = nextId++;
  return {
    activity: { id, startUtc: null, startLocal: `${date}T${time}`, name: null, type: "strength_training", durationSeconds: 3000, calories: null, avgHeartRate: null },
    sets: [{ activityId: id, order: 0, exerciseKey: "BENCH_PRESS/BARBELL_BENCH_PRESS", weightKg: kg, reps, setType: "ACTIVE" }],
  };
}

// counts[i] sessions in the week starting `monday` + 7 i days, on consecutive days from Monday (max 7).
export function weekly(monday: string, counts: number[], kg = 40): StrengthSession[] {
  return counts.flatMap((n, i) => Array.from({ length: n }, (_, d) => plain(addDays(monday, 7 * i + d), "18:00:00", kg)));
}

export const MON = "2026-09-07"; // a Monday
