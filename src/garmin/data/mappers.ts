// Pure functions from Garmin's raw JSON to the cache types. Nothing here throws on a missing or
// oddly typed field: it becomes null.
import type { Activity, DailySummary, StrengthSet } from "./types.ts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

// "2026-09-04 17:30:00" (Garmin's GMT field) to "2026-09-04T17:30:00Z".
function utc(v: unknown): string | null {
  const s = str(v);
  const m = s && /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(s);
  return m ? `${m[1]}T${m[2]}Z` : null;
}
function local(v: unknown): string | null {
  const s = str(v);
  const m = s && /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(s);
  return m ? `${m[1]}T${m[2]}` : null;
}

// Garmin sends epoch milliseconds. The GMT one is a real instant; the Local one is the wall clock
// written as if it were UTC, so reading it back as UTC gives the wall-clock time.
function msUtc(v: unknown): string | null {
  const n = num(v);
  return n === null || n < 0 || n > 4102444800000 || !Number.isFinite(new Date(n).getTime()) ? null : new Date(n).toISOString().slice(0, 19) + "Z";
}
function msLocal(v: unknown): string | null {
  const s = msUtc(v);
  return s === null ? null : s.slice(0, 19);
}

// raw: the list endpoint's array (activitylist-service). Entries without a numeric id are dropped.
export function mapActivities(raw: unknown): Activity[] {
  const out: Activity[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const a = obj(item);
    const id = num(a.activityId);
    if (id === null) continue;
    out.push({
      id, name: str(a.activityName), startUtc: utc(a.startTimeGMT), startLocal: local(a.startTimeLocal), type: str(obj(a.activityType).typeKey),
      durationSeconds: num(a.duration), calories: num(a.calories), avgHeartRate: num(a.averageHR),
    });
  }
  return out;
}

// Garmin reports set weight in grams, so 40000 is 40 kg. A missing weight is null, not 0.
export const GRAMS_PER_KG = 1000;
export function gramsToKg(grams: unknown): number | null {
  const g = num(grams);
  return g === null ? null : g / GRAMS_PER_KG;
}
export function exerciseKey(category: unknown, name: unknown): string | null {
  const parts = [str(category), str(name)].filter((p): p is string => p !== null);
  return parts.length === 0 ? null : parts.join("/");
}
// raw: the exerciseSets endpoint's object. Each set's first exercise names the lift.
export function mapStrengthSets(activityId: number, raw: unknown): StrengthSet[] {
  const sets = obj(raw).exerciseSets;
  return (Array.isArray(sets) ? sets : []).map((item, order): StrengthSet => {
    const s = obj(item);
    const first = obj(Array.isArray(s.exercises) ? s.exercises[0] : undefined);
    return { activityId, order, exerciseKey: exerciseKey(first.category, first.name), reps: num(s.repetitionCount), weightKg: gramsToKg(s.weight), setType: str(s.setType) };
  });
}

export type SummaryPart = Partial<Omit<DailySummary, "date">>;
export function mapUserSummary(raw: unknown): SummaryPart {
  const r = obj(raw);
  return {
    steps: num(r.totalSteps), stepGoal: num(r.dailyStepGoal), restingHeartRate: num(r.restingHeartRate), avgStress: num(r.averageStressLevel),
    bodyBatteryHigh: num(r.bodyBatteryHighestValue), bodyBatteryLow: num(r.bodyBatteryLowestValue),
  };
}
export function mapSleep(raw: unknown): SummaryPart {
  const d = obj(obj(raw).dailySleepDTO);
  return {
    sleepSeconds: num(d.sleepTimeSeconds), sleepScore: num(obj(obj(d.sleepScores).overall).value),
    sleepStartUtc: msUtc(d.sleepStartTimestampGMT), sleepEndUtc: msUtc(d.sleepEndTimestampGMT),
    sleepStartLocal: msLocal(d.sleepStartTimestampLocal), sleepEndLocal: msLocal(d.sleepEndTimestampLocal),
  };
}
// raw: the trainingreadiness endpoint's list, one entry per update that day. The morning value is the entry
// Garmin marks inputContext "AFTER_WAKEUP_RESET" (the earliest if it marks several); with no such mark, the
// entry with the earliest `timestamp` (GMT). An entry without a usable score is skipped.
export const MORNING_READINESS_CONTEXT = "AFTER_WAKEUP_RESET";
export function mapTrainingReadiness(raw: unknown): SummaryPart {
  const entries = (Array.isArray(raw) ? raw : []).map(obj).filter((e) => num(e.score) !== null);
  const at = (e: Obj): string => utc(e.timestamp) ?? "~"; // an entry with no timestamp sorts last
  const earliest = (list: Obj[]): Obj | undefined => [...list].sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0))[0];
  const pick = earliest(entries.filter((e) => e.inputContext === MORNING_READINESS_CONTEXT)) ?? earliest(entries);
  return { trainingReadiness: pick ? num(pick.score) : null, trainingReadinessLevel: pick ? str(pick.level) : null };
}
export function mapHrv(raw: unknown): SummaryPart {
  const s = obj(obj(raw).hrvSummary);
  return { hrvLastNightAvg: num(s.lastNightAvg), hrvStatus: str(s.status) };
}
export function mapDailySummary(date: string, parts: { summary?: unknown; sleep?: unknown; hrv?: unknown; readiness?: unknown }): DailySummary {
  return {
    date, steps: null, stepGoal: null, restingHeartRate: null, avgStress: null, bodyBatteryHigh: null, bodyBatteryLow: null,
    sleepSeconds: null, sleepScore: null, hrvLastNightAvg: null, hrvStatus: null,
    sleepStartUtc: null, sleepEndUtc: null, sleepStartLocal: null, sleepEndLocal: null, trainingReadiness: null, trainingReadinessLevel: null,
    ...mapUserSummary(parts.summary), ...mapSleep(parts.sleep), ...mapHrv(parts.hrv), ...mapTrainingReadiness(parts.readiness),
  };
}
