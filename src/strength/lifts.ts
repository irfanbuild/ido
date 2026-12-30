// Per lift history and status. Statuses are checked in this order, first match wins.
import type { StrengthSession } from "../garmin/data/types.ts";
import { displayName, hasTableName, isUnlabelled } from "./names.ts";
import { isWorking, sessionDate, setVolume } from "./volume.ts";

export const MIN_TREND_SESSIONS = 2; // under this a lift is listed with no trend
export const MIN_PR_SESSIONS = 3; // sessions of a lift, up to and including one, before it can be a PR
export const MIN_FLAT = 4;

export type LiftStatus = { kind: "pr" | "up" | "down" | "steady" | "none" };
export interface Lift {
  key: string; name: string; sessions: number;
  first: number; latest: number; changePercent: number; // best working-set weight per session, kg
  best: number[]; // that weight for every session of the lift, oldest first
  status: LiftStatus;
  run: number; // trailing sessions at the latest weight
  lastDate: string;
}

// The number of trailing sessions that share the latest best weight.
export function flatRun(best: number[]): number {
  let n = 0;
  for (let i = best.length - 1; i >= 0 && best[i] === best[best.length - 1]; i--) n++;
  return n;
}

const percent = (first: number, latest: number): number => Math.round(((latest - first) / first) * 100);

// `best` is the best working-set weight of each session in the range, oldest first. `before` is the best
// weight of any session before the range and `earlier` how many there were. Up, Down and Steady judge the percent the card shows, so a change
// that rounds to 0 is Steady.
export function liftStatus(best: number[], before = 0, earlier = 0): LiftStatus {
  if (best.length < MIN_TREND_SESSIONS) return { kind: "none" };
  const first = best[0]!, latest = best[best.length - 1]!;
  if (earlier + best.length >= MIN_PR_SESSIONS && latest > Math.max(before, ...best.slice(0, -1))) return { kind: "pr" };
  const change = percent(first, latest);
  return { kind: change > 0 ? "up" : change < 0 ? "down" : "steady" };
}

export interface TopSet { weightKg: number; reps: number | null; sets: number; volumeKg: number }

// Each lift of one session: its heaviest working set (most reps at that weight), and all its working
// sets and their volume. A lift with no weight above 0 in the session is left out.
export function topSets(session: StrengthSession): Map<string, TopSet> {
  const found = new Map<string, TopSet>();
  for (const set of session.sets) {
    if (!isWorking(set) || set.exerciseKey === null || isUnlabelled(set.exerciseKey)) continue;
    const t = found.get(set.exerciseKey) ?? { weightKg: 0, reps: null, sets: 0, volumeKg: 0 };
    const weight = set.weightKg ?? 0;
    if (weight > t.weightKg) { t.weightKg = weight; t.reps = set.reps; }
    else if (weight === t.weightKg && set.reps !== null) t.reps = Math.max(t.reps ?? 0, set.reps);
    t.sets += 1;
    t.volumeKg += setVolume(set);
    found.set(set.exerciseKey, t);
  }
  for (const [key, t] of found) if (t.weightKg <= 0) found.delete(key);
  return found;
}

// Dated sessions, oldest first.
export const inOrder = (sessions: StrengthSession[]): StrengthSession[] =>
  sessions.filter((s) => sessionDate(s) !== null)
    .sort((a, b) => (sessionDate(a)! < sessionDate(b)! ? -1 : sessionDate(a)! > sessionDate(b)! ? 1 : a.activity.id - b.activity.id));

export interface LiftReport { lifts: Lift[]; fallbackKeys: string[] }

// Sessions are in the range already; `earlier` are the ones before it, read only to judge a PR. A session
// counts for a lift when it has a working set of that lift with a weight above 0.
export function liftReport(sessions: StrengthSession[], earlier: StrengthSession[] = []): LiftReport {
  const before = new Map<string, { best: number; sessions: number }>();
  for (const s of earlier) {
    for (const [key, t] of topSets(s)) {
      const b = before.get(key) ?? { best: 0, sessions: 0 };
      before.set(key, { best: Math.max(b.best, t.weightKg), sessions: b.sessions + 1 });
    }
  }
  const byKey = new Map<string, { best: number[]; lastDate: string }>();
  const fallback = new Set<string>(); // every labelled working-set key, lift or not
  for (const s of inOrder(sessions)) {
    for (const set of s.sets) if (isWorking(set) && set.exerciseKey !== null && !isUnlabelled(set.exerciseKey) && !hasTableName(set.exerciseKey)) fallback.add(set.exerciseKey);
    for (const [key, t] of topSets(s)) {
      const entry = byKey.get(key) ?? { best: [], lastDate: "" };
      entry.best.push(t.weightKg);
      entry.lastDate = sessionDate(s)!;
      byKey.set(key, entry);
    }
  }
  const lifts: Lift[] = [];
  for (const [key, { best, lastDate }] of byKey) {
    const first = best[0]!, latest = best[best.length - 1]!;
    lifts.push({ key, name: displayName(key), sessions: best.length, first, latest, changePercent: percent(first, latest), best, status: liftStatus(best, before.get(key)?.best, before.get(key)?.sessions), run: flatRun(best), lastDate });
  }
  return { lifts: lifts.sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name)), fallbackKeys: [...fallback].sort() };
}

export interface LiftSession extends TopSet { id: number; date: string; pr: boolean }

// One lift's sessions in the range, oldest first. A PR session is heavier than every session of the lift
// before it, in the range or before it, and is at least the lift's MIN_PR_SESSIONS-th.
export function liftHistory(all: StrengthSession[], key: string, range: { from: string; to: string }): LiftSession[] {
  const out: LiftSession[] = [];
  let best = 0, seen = 0;
  for (const s of inOrder(all)) {
    const top = topSets(s).get(key);
    if (!top) continue;
    const date = sessionDate(s)!;
    seen += 1;
    if (date >= range.from && date <= range.to) out.push({ ...top, id: s.activity.id, date, pr: seen >= MIN_PR_SESSIONS && top.weightKg > best });
    best = Math.max(best, top.weightKg);
  }
  return out;
}

export const fmtKg = (w: number): string => String(Number(w.toFixed(2)));

// The lift that has stayed at one weight longest, at least MIN_FLAT sessions; a tie goes to the most recent.
// An observation only, no advice. One line, or null.
export function insight(lifts: Lift[]): string | null {
  let pick: Lift | null = null;
  for (const lift of lifts) {
    if (lift.run < MIN_FLAT) continue;
    if (!pick || lift.run > pick.run || (lift.run === pick.run && lift.lastDate > pick.lastDate)) pick = lift;
  }
  return pick ? `${pick.name} has stayed at ${fmtKg(pick.latest)} kg for ${pick.run} sessions.` : null;
}
