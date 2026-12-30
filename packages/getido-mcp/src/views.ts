// What the tools say: iDo's reading of the cached data, in the app's own words. Every number, verdict and
// sentence comes from the app's pure modules (src/today, src/strength, src/streaks); this file only picks and
// lays them out as plain text for an assistant. Nothing here fetches: it reads the cache and a clock.
import type { Cache } from "../../../src/cache/types.ts";
import { addDays, localDateOf } from "../../../src/garmin/data/dates.ts";
import type { Activity, DailySummary, StrengthSession } from "../../../src/garmin/data/types.ts";
import { badges, card, nearBadge, streakAt, WEEKLY_TARGET } from "../../../src/streaks/index.ts";
import { chartSummary as volumeSummary, comparable, fmtKg, MIN_FULL_WEEKS, rangeEnding, summarize, type Lift, type RangeChoice } from "../../../src/strength/index.ts";
import {
  activityRows, deltaText, detailOn, evaluateToday, fmtNumber, fmtValue, focusFor, formatDay, heroText, nightText, periodAverage, periodName,
  reasonText, ringsFor, seriesFor, staleHero, stepsText, UNIT, valueText, type Detail, type DetailKey, type SignalResult,
} from "../../../src/today/index.ts";

// What to say about who can read the files: mode 0600 on macOS and Linux, the user profile on Windows.
export const PRIVATE_NOTE = process.platform === "win32" ? "kept in your user profile, protected by Windows" : "readable only by you";
const WIDE = { from: "0000-01-01", to: "9999-12-31" };
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const words = (s: string): string => cap(s.toLowerCase().replace(/_/g, " "));
const plain = (s: string): string => s.replace(/\u00a0/g, " "); // the app keeps "6h 36m" together with a no-break space

export interface Loaded {
  summaries: DailySummary[]; activities: Activity[]; sessions: StrengthSession[];
  lastSyncAt: string | null; lastSyncedDate: string | null;
}
export async function load(cache: Cache & { refresh?(): Promise<void> }): Promise<Loaded> {
  await cache.refresh?.();
  const last = await cache.getLastSync();
  return {
    summaries: await cache.getDailySummaries(WIDE), activities: await cache.getActivities(WIDE), sessions: await cache.getStrengthSessionsBatched(WIDE),
    lastSyncAt: last.lastSyncAt, lastSyncedDate: last.lastSyncedDate,
  };
}

// "Last synced 2 hours ago." The ages the app's Today screen words.
export function age(fromIso: string | null, nowMs: number): string {
  if (fromIso === null) return "Never synced.";
  const minutes = Math.floor((nowMs - Date.parse(fromIso)) / 60_000);
  if (minutes < 1) return "Last synced just now.";
  if (minutes < 60) return `Last synced ${minutes} ${minutes === 1 ? "minute" : "minutes"} ago.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `Last synced ${hours} ${hours === 1 ? "hour" : "hours"} ago.`;
  return `Last synced ${Math.floor(hours / 24)} days ago.`;
}

export interface Filling { done: number; total: number }
const fillingNote = (f?: Filling): string => (f && f.done < f.total ? `The first sync is still fetching older days (${f.done} of ${f.total}); usual ranges and patterns firm up as they arrive.` : "");

// ---------------------------------------------------------------- today

function signalLine(r: SignalResult): string {
  const unit = `${UNIT[r.key]}${r.fromYesterday ? " yesterday" : ""}`.trim();
  const head = `${cap(r.name)}: ${r.value === null ? "no data" : `${valueText(r)}${unit ? ` ${unit}` : ""}`}.`;
  const against = r.band !== null && r.value !== null ? `${deltaText(r)}.` : "";
  return plain(`- ${[head, against, reasonText(r)].filter(Boolean).join(" ")}`);
}

export function todayText(data: Loaded, nowMs: number, filling?: Filling): string {
  const view = evaluateToday(data.summaries, nowMs);
  if (view === null) {
    return ["Not enough history yet. iDo needs about a week of data to learn what is normal for you.", fillingNote(filling), age(data.lastSyncAt, nowMs)].filter(Boolean).join(" ");
  }
  const stale = view.shown < addDays(localDateOf(nowMs), -1);
  const hero = stale ? staleHero(view.shown) : heroText(view.verdict);
  const out: string[] = [`iDo reading for ${formatDay(view.shown)}${view.label ? ` (${view.label})` : ""}`, "", `${hero.headline} ${hero.line}`.trim()];
  if (view.verdict.kind !== "insufficient") out.push(`Verdict: ${view.verdict.kind === "clear" ? "all clear" : view.verdict.kind === "steady" ? "mostly steady" : "recovery low"}.`);
  out.push("", "Signals, each against your own usual (the 14 days before):", ...view.signals.map(signalLine));

  const also: string[] = [];
  const night = nightText(data.summaries, view.shown);
  if (night) also.push(night);
  const sleepRing = ringsFor(view, data.summaries).find((r) => r.key === "sleep");
  if (sleepRing && sleepRing.value !== null) also.push(plain(`Sleep score ${Math.round(sleepRing.value)}: ${sleepRing.line}.`));
  if (view.hrvStatus) also.push(`Garmin's 7-day HRV status: ${words(view.hrvStatus)}.`);
  const day = data.summaries.find((s) => s.date === view.shown);
  if (day?.trainingReadiness != null) also.push(`Training Readiness ${Math.round(day.trainingReadiness)}${day.trainingReadinessLevel ? ` (${words(day.trainingReadinessLevel)})` : ""}, Garmin's own score.`);
  if (view.steps.value !== null) also.push(`Steps ${fmtNumber(view.steps.value)}${view.steps.average === null ? "" : `: ${stepsText(view.steps.value, view.steps.average)}`}.`);
  const rows = activityRows(view.shown, data.activities, data.sessions);
  for (const r of rows) also.push(`Activity: ${r.title}${r.kind ? `, ${r.kind}` : ""}${r.detail ? `, ${r.detail}` : ""}.`);
  if (also.length) out.push("", "What came with it", ...also.map((e) => plain(`- ${e}`)));

  const focus = focusFor(view, data.summaries);
  if (focus.length) out.push("", "Today's Focus", ...focus.map((f) => `- ${f}`));
  out.push("", age(data.lastSyncAt, nowMs));
  const wait = fillingNote(filling);
  if (wait) out.push(wait);
  return out.join("\n");
}

// ---------------------------------------------------------------- signal

export const SIGNAL_NAMES = ["sleep", "hrv", "resting_heart_rate", "body_battery", "stress", "steps", "training_readiness"] as const;
export type SignalName = (typeof SIGNAL_NAMES)[number];
const DETAIL_OF: Record<SignalName, DetailKey> = { sleep: "sleep", hrv: "hrv", resting_heart_rate: "rhr", body_battery: "charge", stress: "stress", steps: "steps", training_readiness: "readiness" };

export const PERIOD_NAMES = ["day", "week", "4_weeks", "3_months"] as const;
export type PeriodName = (typeof PERIOD_NAMES)[number];
const PERIOD_DAYS: Record<PeriodName, number> = { day: 1, week: 7, "4_weeks": 28, "3_months": 90 };

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
// The values of a stretch of the chart; a running day's steps would pull an average down.
const valuesOf = (d: Detail, points: Detail["points"], today: string): number[] =>
  points.flatMap((p) => (p.value === null || (d.key === "steps" && p.date === today) ? [] : [p.value]));
const unitOf = (d: Detail): string => (d.key === "hrv" ? " ms" : d.key === "rhr" ? " bpm" : d.key === "steps" ? " steps" : "");
const amount = (d: Detail, n: number): string => `${fmtValue(d.key, n)}${unitOf(d)}`;

// The period's average against the one before it: what changed.
function changeText(d: Detail, days: number, today: string): string | null {
  if (days > 28) return null; // three months has no earlier three months in the 90 days held
  const now = valuesOf(d, d.points.slice(-days), today);
  const before = valuesOf(d, d.points.slice(-2 * days, -days), today);
  if (now.length < 3 || before.length < 3) return null;
  const diff = Math.round(mean(now)) - Math.round(mean(before));
  const name = days === 7 ? "7-day" : "4-week";
  return diff === 0 ? `The ${name} average is about the same as the ${days} days before.` : `The ${name} average is ${diff > 0 ? "up" : "down"} ${amount(d, Math.abs(diff))} on the ${days} days before.`;
}

export function signalText(data: Loaded, nowMs: number, name: SignalName, period: PeriodName, date?: string, filling?: Filling): string {
  const key = DETAIL_OF[name];
  const strengthDays = new Set(data.sessions.flatMap((s) => (s.activity.startLocal ? [s.activity.startLocal.slice(0, 10)] : [])));
  const series = seriesFor(key, data.summaries, strengthDays, nowMs);
  if (series === null) return `Not enough history yet to read ${name.replace(/_/g, " ")}. ${fillingNote(filling)}`.trim();
  if (date !== undefined && !series.points.some((p) => p.date === date)) return `iDo holds no ${name.replace(/_/g, " ")} for ${date}. It keeps the last 90 days, up to ${series.latest}.`;
  const d = detailOn(series, period === "day" ? (date ?? null) : null);
  const today = localDateOf(nowMs);
  const days = PERIOD_DAYS[period];
  const unit = d.unit ? ` ${d.unit}` : "";
  const out: string[] = [
    `${d.title}, ${period === "day" ? formatDay(d.day) : `last ${periodName(days)}`}${period === "day" && d.label ? ` (${d.label})` : ""}`, "",
    plain(`${period === "day" ? "Value" : `Latest, ${formatDay(d.day)}${d.label ? ` (${d.label})` : ""}`}: ${d.valueText}${unit}.${d.delta ? ` ${d.delta}.` : ""}${d.reason ? ` ${d.reason}` : ""}`),
  ];
  for (const n of d.notes) out.push(plain(n));

  if (period !== "day") {
    const shown = d.points.slice(-days);
    const avg = periodAverage(d, days, today);
    if (avg) out.push("", plain(`${avg.text}.${avg.words ? ` ${avg.words}.` : ""}`));
    const change = changeText(d, days, today);
    if (change) out.push(change);
    const known = shown.filter((p) => p.value !== null);
    if (known.some((p) => p.band)) {
      const under = known.filter((p) => p.band && p.value! < p.band.low).length;
      const above = known.filter((p) => p.band && p.value! > p.band.high).length;
      out.push(`Against your typical range at the time: ${under} ${under === 1 ? "day" : "days"} under, ${above} over, ${known.length - under - above} inside (${known.length} days with data).`);
    } else out.push(`${known.length} days with data.`);
    if (days === 7) {
      out.push("", "Day by day");
      for (const p of shown) {
        const mark = p.value !== null && p.band ? (p.value < p.band.low ? " (under your typical range)" : p.value > p.band.high ? " (over your typical range)" : "") : "";
        out.push(plain(`- ${formatDay(p.date)}: ${p.value === null ? "no data" : `${fmtValue(d.key, p.value)}${mark}`}`));
      }
    } else {
      out.push("", "Week by week (average of the days with data)");
      for (let end = shown.length; end > 0; end -= 7) {
        const chunk = shown.slice(Math.max(0, end - 7), end);
        const vals = valuesOf(d, chunk, today);
        out.push(plain(`- Week ending ${formatDay(chunk.at(-1)!.date)}: ${vals.length === 0 ? "no data" : `${amount(d, mean(vals))} (${vals.length} ${vals.length === 1 ? "day" : "days"})`}`));
      }
    }
  }
  if (d.followed) out.push("", d.followed);
  if (d.associations.length > 0) {
    out.push("", "What it came with (patterns in your own last 28 days, never a cause)", ...d.associations.map((a) => `- ${a.text}`));
    if (d.influence) out.push("", `What you can influence: ${d.influence}`);
  }
  const wait = fillingNote(filling);
  if (wait) out.push("", wait);
  return out.join("\n");
}

// ---------------------------------------------------------------- progress

// The same words as the Progress screen's lift card.
function trend({ status, changePercent }: Pick<Lift, "status" | "changePercent">): string {
  switch (status.kind) {
    case "pr": return `PR, +${changePercent}%`;
    case "up": return `up ${changePercent}%`;
    case "down": return `down ${-changePercent}%`;
    case "steady": return "steady, 0%";
    case "none": return "";
  }
}

export function progressText(data: Loaded, nowMs: number, range: RangeChoice, o: { method?: string; filling?: Filling } = {}): string {
  const today = localDateOf(nowMs);
  const r = rangeEnding(today, range);
  const p = summarize(data.sessions, r);
  const out: string[] = [`Strength progress, ${range === "month" ? "last 30 days" : "last 3 months"} (to ${formatDay(today)})`, ""];
  if (data.sessions.length === 0) {
    out.push(o.method === "personalKey"
      ? "No strength sessions: a Personal API key does not carry strength sets. Sign in with your Garmin email and password (npx getido-mcp login) to get Progress."
      : "No strength sessions in the cache yet. If you lift and log it on your watch, call sync.");
    return out.join("\n");
  }
  out.push(p.headline.kind === "notEnough"
    ? `Not enough data for a headline yet: it compares your first and latest full week in this range and needs ${MIN_FULL_WEEKS} full weeks with workouts.`
    : p.headline.text);
  out.push(`${p.sessionCount} ${p.sessionCount === 1 ? "session" : "sessions"} in this range.`);
  if (comparable(p.weeks).length > 0) out.push(volumeSummary(p.weeks));
  if (p.insight) out.push(p.insight);
  if (p.lifts.length > 0) {
    out.push("", "Lifts (best working set per session)");
    for (const l of p.lifts) {
      out.push(l.sessions === 1 ? `- ${l.name}: 1 session, ${fmtKg(l.latest)} kg.` : `- ${l.name}: ${l.sessions} sessions, ${fmtKg(l.first)} kg to ${fmtKg(l.latest)} kg${trend(l) ? `, ${trend(l)}` : ""}.`);
    }
  }
  const { streak, currentWeek } = streakAt(data.sessions, today);
  const line = card(data.sessions, today);
  out.push("", `Streak: ${streak === 0 ? "none yet" : `${streak} ${streak === 1 ? "week" : "weeks"}`} (${WEEKLY_TARGET} sessions in a week counts). This week ${currentWeek.sessions} of ${WEEKLY_TARGET}. ${line.text}`);
  const near = nearBadge(data.sessions, today);
  if (near) out.push(near.endsWith(".") ? near : `${near}.`);
  out.push("", "Badges");
  for (const b of badges(data.sessions, today)) out.push(b.earned ? `- ${b.name}: earned ${formatDay(b.date)}.` : `- ${b.name}: ${b.text}.`);
  const wait = fillingNote(o.filling);
  if (wait) out.push("", wait);
  return out.join("\n");
}

// ---------------------------------------------------------------- status

export interface StatusInfo {
  signedIn: { displayName: string; method: "garmin" | "personalKey" } | null;
  days: number; first: string | null; last: string | null; strengthSessions: number;
  lastSyncAt: string | null; lastSyncedDate: string | null;
  sync: { running: boolean; done: number; total: number; lastError: string | null };
  configDir?: string; // the terminal command says where; the assistant is never told a path
}
export function statusText(s: StatusInfo, nowMs: number): string {
  const out = [
    s.signedIn ? `Signed in to Garmin as ${s.signedIn.displayName} (${s.signedIn.method === "personalKey" ? "Personal API key" : "Garmin sign-in"}).` : "Not signed in. Run `npx getido-mcp login` in a terminal.",
    s.days === 0 ? "No days held yet." : `Days held: ${s.days}${s.first && s.last ? ` (${s.first} to ${s.last})` : ""}. Strength sessions: ${s.strengthSessions}.`,
    age(s.lastSyncAt, nowMs),
  ];
  if (s.sync.running) out.push(`A sync is running: ${s.sync.done} of ${s.sync.total} days of the first sync are in.`);
  else if (s.sync.done < s.sync.total && s.days > 0) out.push(`The first sync is not finished (${s.sync.done} of ${s.sync.total} days). Call sync to carry on.`);
  if (s.sync.lastError) out.push(`The last sync did not finish. ${s.sync.lastError}`);
  if (s.configDir) out.push(`Files are in ${s.configDir} (tokens.json and cache.json; ${PRIVATE_NOTE}).`);
  return out.join("\n");
}
