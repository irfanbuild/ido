// Pure functions from the Personal API's JSON to the cache types (the shapes are Garmin's published
// Swagger schemas). As in ../mappers.ts, a missing or oddly typed field is null, never zero.
import { mapDailySummary, mapHrv } from "../mappers.ts";
import type { DailySummary } from "../types.ts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
// Negative numbers are Garmin's "not measured".
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

// The sleep times. The schema calls them date-time strings "in ms"; the app API sends epoch
// milliseconds. Both are read. `local` is the wall clock: a number is that clock written as if UTC,
// and a string keeps its date and time as written. A string with no zone is UTC when it is not local.
function sleepTime(v: unknown, local: boolean): string | null {
  const text = typeof v === "string" ? v.trim() : "";
  const ms = typeof v === "number" ? v : /^\d{9,}$/.test(text) ? Number(text) : null;
  const iso = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(text);
  if (local && iso) return `${iso[1]}T${iso[2]}`;
  const at = ms ?? (iso ? Date.parse(`${iso[1]}T${iso[2]}${iso[4] ?? "Z"}`) : NaN);
  if (!Number.isFinite(at) || at < 0 || at > 4102444800000) return null;
  const out = new Date(at).toISOString().slice(0, 19);
  return local ? out : `${out}Z`;
}

// Entries of a range reply by their calendar date. A day can come once per `source` (another tracker
// linked to Garmin Connect): Garmin's own wins; among equals the later one does.
const fromGarmin = (e: Obj): boolean => typeof e.source === "string" && e.source.toLowerCase() === "garmin";
function byDate(entries: Obj[]): Map<string, Obj> {
  const out = new Map<string, Obj>();
  for (const e of entries) {
    if (typeof e.calendarDate !== "string") continue;
    const date = e.calendarDate.slice(0, 10);
    const had = out.get(date);
    if (!had || fromGarmin(e) || !fromGarmin(had)) out.set(date, e);
  }
  return out;
}
// /usersummary-service/v2/dailysummaries: { data: [...] }
export const summariesByDate = (raw: unknown): Map<string, Obj> => byDate(list(obj(raw).data));
// /sleep-service/sleep/dailySleepSummariesByDate: a list of sleep records (or of { dailySleepDTO }).
export const sleepByDate = (raw: unknown): Map<string, Obj> => byDate(list(raw).map((e) => (e.dailySleepDTO ? obj(e.dailySleepDTO) : e)));
// /hrv-service/hrv/daily/{from}/{to}: { hrvSummaries: [...] }
export const hrvByDate = (raw: unknown): Map<string, Obj> => byDate(list(obj(raw).hrvSummaries));

export function mapPersonalDay(date: string, parts: { summary?: Obj | undefined; sleep?: Obj | undefined; hrv?: Obj | undefined }): DailySummary {
  const out = mapDailySummary(date, {}); // every field null, Training Readiness for good
  // A day with no wellness data can still carry zeros.
  const day = parts.summary && parts.summary.includesWellnessData !== false ? parts.summary : {};
  const steps = obj(obj(day.movement).steps);
  const battery = obj(day.bodyBattery);
  out.steps = num(steps.value);
  out.stepGoal = num(steps.goal);
  out.restingHeartRate = num(obj(day.heartRate).restingValue);
  out.avgStress = num(obj(day.stress).avgLevel);
  out.bodyBatteryHigh = num(battery.maxValue);
  out.bodyBatteryLow = num(battery.minValue);
  const sleep = parts.sleep ?? {};
  out.sleepSeconds = num(sleep.sleepTimeSeconds);
  out.sleepScore = num(obj(obj(sleep.sleepScores).overall).value);
  out.sleepStartUtc = sleepTime(sleep.sleepStartTimestampGMT, false);
  out.sleepEndUtc = sleepTime(sleep.sleepEndTimestampGMT, false);
  out.sleepStartLocal = sleepTime(sleep.sleepStartTimestampLocal, true);
  out.sleepEndLocal = sleepTime(sleep.sleepEndTimestampLocal, true);
  return { ...out, ...mapHrv({ hrvSummary: parts.hrv }) };
}
