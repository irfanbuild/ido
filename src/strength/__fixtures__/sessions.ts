import type { StrengthSession, StrengthSet } from "../../garmin/data/types.ts";

let nextId = 1;
export const set = (exerciseKey: string | null, weightKg: number | null, reps: number | null, setType: string | null = "ACTIVE"): StrengthSet =>
  ({ activityId: 0, order: 0, exerciseKey, weightKg, reps, setType });
export function session(startLocal: string, sets: StrengthSet[], id: number = nextId++): StrengthSession {
  return { activity: { id, name: null, startUtc: null, startLocal, type: "strength_training", durationSeconds: 3000, calories: null, avgHeartRate: null }, sets: sets.map((s, order) => ({ ...s, activityId: id, order })) };
}
export const BENCH = "BENCH_PRESS/BARBELL_BENCH_PRESS";
export const SQUAT = "SQUAT/BARBELL_BACK_SQUAT";
export const ROW = "ROW/BARBELL_ROW";

// One session per entry, a day apart from 2026-01-05 (a Monday), one lift, the given best weights.
export function history(key: string, weights: number[], startDate = "2026-01-05"): StrengthSession[] {
  return weights.map((w, i) => {
    const d = new Date(Date.parse(`${startDate}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    return session(`${d}T18:00:00`, [set(key, w, 5), set(key, w - 5, 5)]);
  });
}

// The owner-shaped fixture: range 2026-09-04 to 2026-12-02, 12 full weeks (Monday 7 Sep to Sunday 29 Nov),
// three sessions a week. First full week 8.5 t, last full week 18.8 t. Bench flat at 40 kg for the last 13
// sessions, squat a PR, row down for 2 sessions. An unlabelled filler set tops each week up to its target.
export const OWNER_RANGE = { from: "2026-09-04", to: "2026-12-02" };
export function ownerFixture(): StrengthSession[] {
  const out: StrengthSession[] = [];
  for (let w = 0; w < 12; w++) {
    const target = Math.round(8500 + ((18800 - 8500) * w) / 11);
    const sets: StrengthSession["sets"][] = [[], [], []];
    let lifted = 0;
    for (let d = 0; d < 3; d++) {
      const n = w * 3 + d;
      const lifts = [set(BENCH, n >= 23 ? 40 : 30, 10), set(SQUAT, 60 + 1.25 * n, 5), set(ROW, n >= 34 ? 45 : 50, 8), set(ROW, null, null, "REST")];
      lifted += lifts.reduce((a, s) => a + (s.weightKg ?? 0) * (s.reps ?? 0), 0);
      sets[d] = lifts;
    }
    sets[0]!.push(set(null, target - lifted, 1)); // a weight in kg, 1 rep
    for (let d = 0; d < 3; d++) {
      const day = 7 + w * 7 + d * 2; // Monday, Wednesday, Friday counted from 1 Sep
      const date = new Date(Date.parse("2026-09-01T00:00:00Z") + (day - 1) * 86_400_000).toISOString().slice(0, 10);
      out.push(session(`${date}T18:00:00`, sets[d]!));
    }
  }
  return out;
}
