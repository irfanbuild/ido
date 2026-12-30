// Today's Focus: two or three next steps from the verdict and the signals, each a few words. The numbers
// behind them are on the rings, the cards and behind "See what changed". Pure; rules in docs/today.md.
import { addDays, eachDate } from "../garmin/data/dates.ts";
import type { DailySummary } from "../garmin/data/types.ts";
import { BASELINE_DAYS, MIN_BASELINE_DAYS, type SignalKey, type TodayView } from "./rules.ts";
import { fmtClock, fmtMinutes } from "./words.ts";

export const MAX_FOCUS_LINES = 3;
const BEDTIME_STEP = 5; // minutes: the usual bedtime is rounded to this

// The median time the user fell asleep over the nights before the shown day, in minutes after midnight.
// Counted from noon, so 11:50 pm and 12:10 am are twenty minutes apart. Null under a week of nights.
export function usualBedtime(summaries: DailySummary[], shown: string): number | null {
  const days = new Set(eachDate(addDays(shown, -BASELINE_DAYS), addDays(shown, -1)));
  const times = summaries.flatMap((s) => {
    const m = days.has(s.date) ? /T(\d{2}):(\d{2})/.exec(s.sleepStartLocal ?? "") : null;
    return m ? [(Number(m[1]) * 60 + Number(m[2]) + 720) % 1440] : [];
  }).sort((a, b) => a - b);
  if (times.length < MIN_BASELINE_DAYS) return null;
  const mid = times.length >> 1;
  const median = times.length % 2 ? times[mid]! : (times[mid - 1]! + times[mid]!) / 2;
  return (Math.round(median / BEDTIME_STEP) * BEDTIME_STEP + 720) % 1440;
}

// What to do about the first signal that is off.
const ADVICE: Record<SignalKey, string> = {
  hrv: "Leave a little in the tank.", restingHeartRate: "Favour easy movement.", sleep: "Rest when you can.",
  bodyBattery: "Pace yourself today.", stress: "Take a short, quiet break.",
};
const DAY = { low: "Keep training easy.", steady: "A normal session is fine.", clear: "Good day to push." };
// "11 pm" on the hour, "11:10 pm" otherwise.
const bedClock = (minutes: number): string => fmtClock(minutes).replace(":00 ", " ");

// Empty without a verdict, when the newest numbers are older than yesterday, and when there is only one
// thing to say.
export function focusFor(view: TodayView | null, summaries: DailySummary[]): string[] {
  if (view === null || view.verdict.kind === "insufficient" || view.shown < addDays(view.today, -1)) return [];
  const { kind, off } = view.verdict;
  const lines = [DAY[kind]];

  const firstOff = view.signals.find((r) => off.includes(r.key));
  const battery = view.signals.find((r) => r.key === "bodyBattery");
  if (firstOff) lines.push(ADVICE[firstOff.key]);
  else if (battery && battery.value !== null) lines.push("Your energy is there.");

  const bedtime = usualBedtime(summaries, view.shown);
  const sleep = view.signals.find((r) => r.key === "sleep");
  if (bedtime !== null) lines.push(kind === "clear" ? `Keep bed near ${bedClock(bedtime)}.` : `Aim for bed by ${bedClock(bedtime)}.`);
  else if (sleep?.band) lines.push(`Aim for ${fmtMinutes(sleep.band.mean)} of sleep.`);
  return lines.length < 2 ? [] : lines.slice(0, MAX_FOCUS_LINES);
}
