// What the day view says about one day: each number Garmin has for it, against the usual of that day, and
// the night's times. A number without data has no row. Pure; rules in docs/today.md.
import type { DailySummary } from "../garmin/data/types.ts";
import { DETAIL_TITLE, type DetailKey } from "./detail.ts";
import { byDate, resultOn, SIGNALS, stepsAverage, type SignalKey } from "./rules.ts";
import { levelOf, type Level } from "./status.ts";
import { clockOf, deltaText, fmtNumber, STILL_BUILDING, stepsText, UNIT, valueText } from "./words.ts";

export interface DayRow { key: DetailKey; name: string; value: string; unit: string; words: string; level: Level }

const ORDER: [DetailKey, SignalKey | "steps" | "readiness"][] = [
  ["sleep", "sleep"], ["charge", "bodyBattery"], ["stress", "stress"], ["hrv", "hrv"], ["rhr", "restingHeartRate"], ["steps", "steps"], ["readiness", "readiness"],
];

export function dayRows(summaries: DailySummary[], date: string, today: string): DayRow[] {
  const days = byDate(summaries);
  const found = days.get(date);
  if (!found) return [];
  return ORDER.flatMap(([key, of]): DayRow[] => {
    const name = DETAIL_TITLE[key];
    const def = SIGNALS.find((d) => d.key === of);
    if (def) {
      const r = resultOn(def, days, date);
      if (r.value === null) return [];
      // Body Battery and stress of a running day are part numbers: said, never judged.
      const running = def.partDay && date === today;
      return [{ key, name, value: valueText(r), unit: UNIT[def.key], words: running ? STILL_BUILDING : deltaText(r), level: running ? "neutral" : levelOf(r) }];
    }
    if (of === "steps") {
      if (found.steps === null) return [];
      const average = stepsAverage(days, date);
      const words = date === today ? STILL_BUILDING : average === null ? "" : stepsText(found.steps, average);
      return [{ key, name, value: fmtNumber(found.steps), unit: "", words, level: "neutral" }];
    }
    if (found.trainingReadiness === null) return [];
    const level = (found.trainingReadinessLevel ?? "").toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
    return [{ key, name, value: fmtNumber(found.trainingReadiness), unit: "", words: level, level: "neutral" }];
  });
}

// "Asleep 11:05 pm to 6:30 am."; null without both times.
export function nightText(summaries: DailySummary[], date: string): string | null {
  const found = summaries.find((s) => s.date === date);
  const start = clockOf(found?.sleepStartLocal ?? null);
  const end = clockOf(found?.sleepEndLocal ?? null);
  return start && end ? `Asleep ${start} to ${end}.` : null;
}
