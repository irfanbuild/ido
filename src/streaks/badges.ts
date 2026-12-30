// Badges, derived from the cached sessions and stored nowhere. A badge unlocks on the first window that
// qualifies, scanning all history up to `today`; its date is that window's last day. Once earned it stays.
import type { StrengthSession } from "../garmin/data/types.ts";
import { comparable, headline, liftReport, MIN_FULL_WEEKS, sessionDate, weeklyVolumes } from "../strength/index.ts";
import { firstSessionDate, hit, sessionsUpTo, weeksUpTo } from "./weeks.ts";

export const TEN_SESSIONS = 10;
export const FIFTY_SESSIONS = 50;
export const STEADY_WINDOW = 8;
export const STEADY_HITS = 7;

export type BadgeId = "ten" | "fifty" | "steady" | "volume-doubled" | "first-pr";
export type Badge =
  | { id: BadgeId; name: string; earned: true; date: string }
  | { id: BadgeId; name: string; earned: false; current: number; target: number; text: string };

const sorted = (sessions: StrengthSession[]): StrengthSession[] =>
  sessions.filter((s) => sessionDate(s) !== null).sort((a, b) => (sessionDate(a)! < sessionDate(b)! ? -1 : sessionDate(a)! > sessionDate(b)! ? 1 : a.activity.id - b.activity.id));

const earned = (id: BadgeId, name: string, date: string): Badge => ({ id, name, earned: true, date });
const notYet = (id: BadgeId, name: string, current: number, target: number, unit: string): Badge =>
  ({ id, name, earned: false, current, target, text: `${current} / ${target} ${unit}` });

function countBadge(id: BadgeId, name: string, n: number, ordered: StrengthSession[]): Badge {
  return ordered.length >= n ? earned(id, name, sessionDate(ordered[n - 1]!)!) : notYet(id, name, ordered.length, n, "sessions");
}

// 7 hits in 8 consecutive completed weeks, counted from the first session's week (needs 8 weeks of history).
// Not earned: the best count of hits in any window so far (a window may be shorter than 8 at the start).
function steady(all: StrengthSession[], today: string): Badge {
  const name = "Steady";
  const done = weeksUpTo(all, today).filter((w) => w.end < today);
  let best = 0;
  for (let i = 0; i < done.length; i++) {
    const window = done.slice(Math.max(0, i - STEADY_WINDOW + 1), i + 1);
    const hits = window.filter(hit).length;
    if (i >= STEADY_WINDOW - 1 && hits >= STEADY_HITS) return earned("steady", name, window[window.length - 1]!.end);
    best = Math.max(best, hits);
  }
  return notYet("steady", name, best, STEADY_HITS, "weeks");
}

// 005's headline rule over all history: the first full week against the latest full week, checked at the
// end of every week. Not earned: the ratio now, as a multiple of the first full week, and 2.
function doubled(all: StrengthSession[], today: string): Badge {
  const name = "Volume doubled";
  const sessions = sessionsUpTo(all, today);
  const first = firstSessionDate(sessions);
  let ratio = 0;
  if (first !== null) {
    const weeks = weeklyVolumes(sessions, { from: first, to: today });
    const fullEnds = weeks.filter((w) => w.full).map((w) => w.end);
    for (const end of fullEnds) {
      const h = headline(weeklyVolumes(sessions, { from: first, to: end }));
      if (h.kind === "doubled") return earned("volume-doubled", name, end);
    }
    const full = comparable(weeks);
    const f = full[0], l = full[full.length - 1];
    if (full.length >= MIN_FULL_WEEKS && f && l && f.volumeKg > 0) ratio = Math.round((l.volumeKg / f.volumeKg) * 100) / 100;
  }
  return { id: "volume-doubled", name, earned: false, current: ratio, target: 2, text: `${ratio.toFixed(2)}× / 2× first week` };
}

// 005's PR status: the first session after which some lift's latest session is a PR (needs 3 sessions of the lift).
function firstPr(ordered: StrengthSession[]): Badge {
  const name = "First PR";
  for (let i = 0; i < ordered.length; i++) {
    const d = sessionDate(ordered[i]!)!;
    if (ordered[i + 1] && sessionDate(ordered[i + 1]!) === d) continue; // judge after the whole day
    const { lifts } = liftReport(ordered.slice(0, i + 1));
    if (lifts.some((l) => l.status.kind === "pr" && l.lastDate === d)) return earned("first-pr", name, d);
  }
  return notYet("first-pr", name, 0, 1, "PR");
}

export function badges(all: StrengthSession[], today: string): Badge[] {
  const ordered = sorted(sessionsUpTo(all, today));
  return [
    countBadge("ten", "Ten sessions", TEN_SESSIONS, ordered),
    countBadge("fifty", "Fifty sessions", FIFTY_SESSIONS, ordered),
    steady(all, today),
    doubled(all, today),
    firstPr(ordered),
  ];
}
