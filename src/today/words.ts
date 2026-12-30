// The words on Today: values, deltas against the usual, one line of context, today's activity rows.
// Pure. Wording stays calm: a move is context and a next step, never an alarm.
import type { Activity, StrengthSession } from "../garmin/data/types.ts";
import type { SignalKey, SignalResult } from "./rules.ts";
import { levelOf, type Level } from "./status.ts";

export const fmtMinutes = (minutes: number): string => {
  const total = Math.round(minutes);
  return total < 60 ? `${total}m` : `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, "0")}m`;
};
export const fmtNumber = (n: number): string => Math.round(n).toLocaleString("en-US");
// Minutes after midnight as a 12 hour clock time: 1390 is "11:10 pm".
export const fmtClock = (minutes: number): string => {
  const h = Math.floor(minutes / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(Math.floor(minutes % 60)).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
// "2026-12-01T23:10:00" as "11:10 pm"; null when there is no time.
export function clockOf(localIso: string | null): string | null {
  const m = /T(\d{2}):(\d{2})/.exec(localIso ?? "");
  return m ? fmtClock(Number(m[1]) * 60 + Number(m[2])) : null;
}
const fmtSignal = (key: SignalKey, n: number): string => (key === "sleep" ? fmtMinutes(n) : fmtNumber(n));

export const UNIT: Record<SignalKey, string> = { hrv: "ms", restingHeartRate: "bpm", sleep: "", bodyBattery: "peak", stress: "avg" };

export function valueText(r: SignalResult): string { return r.value === null ? "No data" : fmtSignal(r.key, r.value); }

// The short form under a ring, the same words as the tiles (Irfan, 26-12): "6 below typical", "25 well below
// typical", "Within typical". "Well" marks the well off level in words, so it never rests on colour.
export function usualWords(delta: number, level: Level, unit = ""): string {
  if (delta === 0) return "Within typical";
  return `${Math.max(1, Math.round(Math.abs(delta)))}${unit} ${level === "bad" ? "well " : ""}${delta < 0 ? "below" : "above"} typical`;
}

export type Ranged = SignalKey | "sleepScore";
const RANGE_UNIT: Partial<Record<Ranged, string>> = { hrv: " ms", restingHeartRate: " bpm", sleep: " min" };

// "6h 36m" does not break across lines.
const keepTogether = (text: string): string => text.replace(/(?<=\dh) /g, "\u00a0");
const fmtRanged = (key: Ranged, n: number): string => (key === "sleep" ? fmtMinutes(n) : fmtNumber(n));
// The gap as words: "26 min", "1h 35m" (a sleep gap of an hour or more is in hours and minutes), "6 ms".
const gapOf = (key: Ranged, delta: number): string => {
  const gap = Math.max(1, Math.round(Math.abs(delta)));
  return key === "sleep" && gap >= 60 ? fmtMinutes(gap) : `${gap}${RANGE_UNIT[key] ?? ""}`;
};

// The verdict of a tile in one line: the gap and the typical range. "6 ms below your typical range (42–50)",
// "1h 35m well below your typical range (6h 36m–7h 54m)". "Well" marks the well off level in words, so it
// never rests on colour. The band's edges are whole (rules.ts, `wholeBand`).
export function verdictText(key: Ranged, delta: number, level: Level, band: { low: number; high: number }): string {
  const range = `typical range (${fmtRanged(key, band.low)}–${fmtRanged(key, band.high)})`;
  const text = delta === 0 ? `Within your ${range}` : `${gapOf(key, delta)} ${level === "bad" ? "well " : ""}${delta < 0 ? "below" : "above"} your ${range}`;
  return keepTogether(text);
}

// The detail header's line 2: the same gap without the range, which sits on its own line under it.
// "26 min above your usual", "Within your usual", "1h 35m well below your usual".
export function shortVerdictText(key: Ranged, delta: number, level: Level): string {
  if (delta === 0) return "Within your usual";
  return keepTogether(`${gapOf(key, delta)} ${level === "bad" ? "well " : ""}${delta < 0 ? "below" : "above"} your usual`);
}

// The detail header's line 3: "Usual range 6h 36m–7h 54m".
export function rangeLineText(key: Ranged, band: { low: number; high: number }): string {
  return keepTogether(`Usual range ${fmtRanged(key, band.low)}–${fmtRanged(key, band.high)}`);
}

// Empty without a value or a baseline.
export function deltaText(r: SignalResult): string {
  return r.value === null || r.band === null ? "" : verdictText(r.key, r.delta, levelOf(r), r.band);
}

// The detail header's two short lines for a signal; empty without a value or a baseline.
export function shortDeltaText(r: SignalResult): { verdict: string; range: string } {
  return r.value === null || r.band === null ? { verdict: "", range: "" } : { verdict: shortVerdictText(r.key, r.delta, levelOf(r)), range: rangeLineText(r.key, r.band) };
}

// Steps have no range: the gap to the 14-day average.
export function stepsText(value: number, average: number): string {
  const diff = Math.round(value - average);
  const of = `your 14-day average (${fmtNumber(average)})`;
  return diff === 0 ? `Right on ${of}` : `${fmtNumber(Math.abs(diff))} ${diff < 0 ? "below" : "above"} ${of}`;
}

// The detail header's short lines for steps: "6,280 below your average" and "14-day average 8,200".
export function stepsShortText(value: number, average: number): { verdict: string; range: string } {
  const diff = Math.round(value - average);
  return { verdict: diff === 0 ? "Right on your average" : `${fmtNumber(Math.abs(diff))} ${diff < 0 ? "below" : "above"} your average`, range: `14-day average ${fmtNumber(average)}` };
}

export const STILL_BUILDING = "Today's is still building.";

// The one short reason under a verdict; nothing to explain for a value within its range.
const REASON: Record<SignalKey, { off: string; better: string; missing: string }> = {
  hrv: { off: "A short night, stress or a hard session often does this.", better: "A good sign.", missing: "Garmin has no HRV for last night." },
  sleep: { off: "An earlier night would help.", better: "", missing: "Garmin has no sleep for last night." },
  bodyBattery: { off: "Take it easy and it should come back.", better: "A good sign.", missing: "Garmin has no Body Battery for this day." },
  restingHeartRate: { off: "A short night, stress or a hard session often does this.", better: "A good sign.", missing: "Garmin has no resting heart rate for this day." },
  stress: { off: "A short walk or a quiet break can help.", better: "A calmer day.", missing: "Garmin has no stress for this day." },
};

// `past`: a day other than the latest one, so nothing is said about last night.
export function reasonText(r: SignalResult, past = false): string {
  if (r.fromYesterday) return STILL_BUILDING;
  const c = REASON[r.key];
  if (r.status === "missing") return past ? `Garmin has no ${r.name} for this day.` : c.missing;
  if (r.status === "no-baseline") return "Needs about a week of data to learn your typical range.";
  return r.status === "in" ? "" : c[r.status];
}

export function humanize(key: string | null): string {
  if (key === null || key === "") return "Activity";
  const s = key.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// `title` is Garmin's own name for the activity when it has one, and `kind` is then its type.
export interface ActivityRow { id: number; title: string; kind: string; detail: string; heartRate: number | null }
// Activities that started on `date`, newest first: name, type, duration, calories, average heart rate,
// and working sets for strength.
export function activityRows(date: string, activities: Activity[], sessions: StrengthSession[]): ActivityRow[] {
  const sets = new Map(sessions.map((s) => [s.activity.id, s.sets.filter((x) => x.setType === "ACTIVE").length]));
  return activities.filter((a) => a.startLocal?.slice(0, 10) === date)
    .sort((a, b) => (b.startUtc ?? "").localeCompare(a.startUtc ?? "") || b.id - a.id)
    .map((a) => {
      const parts: string[] = [];
      if (sets.get(a.id)) parts.push(sets.get(a.id) === 1 ? "1 set" : `${sets.get(a.id)} sets`); // none known: say nothing
      if (a.durationSeconds !== null) parts.push(fmtMinutes(a.durationSeconds / 60));
      if (a.calories !== null) parts.push(`${fmtNumber(a.calories)} kcal`);
      const title = a.name ?? humanize(a.type);
      return { id: a.id, title, kind: a.name === null ? "" : humanize(a.type), detail: parts.join(" · "), heartRate: a.avgHeartRate };
    });
}
