// What the badge screen says: the rule in plain words, when an earned badge was earned and by which
// session, and when one in progress is on track to be, from the recent pace. Pure, `today` passed in;
// the rules themselves are badges.ts (docs/progress.md).
import { addDays } from "../garmin/data/dates.ts";
import type { StrengthSession } from "../garmin/data/types.ts";
import { comparable, displayName, inOrder, isWorking, liftReport, sessionDate, topSets, weeklyVolumes } from "../strength/index.ts";
import { formatDay } from "../today/index.ts";
import { badges, STEADY_HITS, STEADY_WINDOW, type Badge, type BadgeId } from "./badges.ts";
import { firstSessionDate, hit, sessionsUpTo, WEEKLY_TARGET, weeksUpTo } from "./weeks.ts";

export const RULES: Record<BadgeId, string> = {
  ten: "Log 10 strength workouts.",
  fifty: "Log 50 strength workouts.",
  steady: `Do ${WEEKLY_TARGET} strength workouts a week in ${STEADY_HITS} of any ${STEADY_WINDOW} weeks in a row. Weeks run Monday to Sunday.`,
  "volume-doubled": "Lift twice as much in a full week as in your first full week. Volume is weight times reps, over at least 3 full weeks.",
  "first-pr": "Lift more than ever before on a lift you have done at least 3 times.",
};

export const NOT_ENOUGH_RECENT = "Not enough recent sessions to project.";
const PACE_DAYS = 28;
const VOLUME_WEEKS = 4; // the recent weeks compared with the same number before them
const FAR_WEEKS = 52;

export const badgeIds = Object.keys(RULES) as BadgeId[];
export const isBadgeId = (key: string): key is BadgeId => Object.hasOwn(RULES, key);

// Sessions a week over the last 28 days, or since the first session when that is more recent.
export function pace(all: StrengthSession[], today: string): number {
  const sessions = sessionsUpTo(all, today);
  const first = firstSessionDate(sessions);
  if (first === null) return 0;
  const age = Math.round((Date.parse(today) - Date.parse(first)) / 86_400_000) + 1;
  const days = Math.min(PACE_DAYS, Math.max(7, age));
  const from = addDays(today, 1 - days);
  return sessions.filter((s) => sessionDate(s)! >= from).length / (days / 7);
}

const paceText = (n: number): string => `At your pace of ${Number(n.toFixed(1))} ${Number(n.toFixed(1)) === 1 ? "session" : "sessions"} a week`;
const day = (date: string): string => formatDay(date).replace(/^\S+ /, "");
const weeksText = (n: number): string => `${n} ${n === 1 ? "week" : "weeks"}`;

// The first Sunday on which Steady unlocks if every week from this one reaches the target. This week counts
// only if it has, or still can (one session a day).
function steadyDate(all: StrengthSession[], today: string): string {
  const weeks = weeksUpTo(all, today);
  const now = weeks[weeks.length - 1]!;
  const daysLeft = Math.round((Date.parse(now.end) - Date.parse(today)) / 86_400_000) + 1;
  const hits = weeks.slice(0, -1).map(hit);
  hits.push(hit(now) || WEEKLY_TARGET - now.sessions <= daysLeft);
  let end = now.end;
  const unlocked = () => hits.length >= STEADY_WINDOW && hits.slice(-STEADY_WINDOW).filter(Boolean).length >= STEADY_HITS;
  // A window ending on an earlier week never unlocked it, so only the ones from this week on are tried.
  while (!unlocked()) { hits.push(true); end = addDays(end, 7); }
  return end;
}

function volumeOutlook(all: StrengthSession[], today: string): string {
  const sessions = sessionsUpTo(all, today);
  const weeksFull = weeklyVolumes(sessions, { from: firstSessionDate(sessions)!, to: today }).filter((w) => w.full);
  const full = comparable(weeksFull);
  const base = full[0]?.volumeKg ?? 0;
  if (full.length < 2 * VOLUME_WEEKS || base <= 0) return `Not enough data to project: it takes ${2 * VOLUME_WEEKS} full weeks with workouts.`;
  const mean = (from: number, to?: number) => full.slice(from, to).reduce((n, w) => n + w.volumeKg, 0) / VOLUME_WEEKS;
  const gain = (mean(-VOLUME_WEEKS) - mean(-2 * VOLUME_WEEKS, -VOLUME_WEEKS)) / VOLUME_WEEKS;
  if (gain <= 0) return "Your weekly volume has not risen over the last 8 full weeks, so there is no date yet.";
  const weeks = Math.max(1, Math.ceil((2 * base - full[full.length - 1]!.volumeKg) / gain));
  if (weeks > FAR_WEEKS) return "At your recent rise in weekly volume, this is more than a year away.";
  return `At your recent rise in weekly volume, about ${weeksText(weeks)}: around ${day(addDays(weeksFull[weeksFull.length - 1]!.end, 7 * weeks))}.`;
}

export function outlook(all: StrengthSession[], badge: Badge & { earned: false }, today: string): string {
  const rate = pace(all, today);
  if (rate === 0) return NOT_ENOUGH_RECENT;
  if (badge.id === "ten" || badge.id === "fifty") {
    const days = Math.ceil(((badge.target - badge.current) / rate) * 7);
    return `${paceText(rate)}, about ${weeksText(Math.ceil(days / 7))}: around ${day(addDays(today, days))}.`;
  }
  if (badge.id === "steady") {
    if (rate < WEEKLY_TARGET) return `${paceText(rate)} you are not on track: it needs ${WEEKLY_TARGET} a week.`;
    return `With ${WEEKLY_TARGET} sessions every week from now, it unlocks around ${day(steadyDate(all, today))}.`;
  }
  if (badge.id === "volume-doubled") return volumeOutlook(all, today);
  return "A PR can come in any session, so there is no date to project.";
}

export interface EarnedBy { name: string; date: string; detail: string }

// The session an earned badge was earned with: the 10th or 50th, the first one with a PR, or for a badge
// judged by the week the last session up to that Sunday.
export function earnedBy(all: StrengthSession[], id: BadgeId, date: string): EarnedBy | null {
  const ordered = inOrder(all).filter((s) => sessionDate(s)! <= date);
  let found = ordered[ordered.length - 1];
  let lift = "";
  if (id === "ten") found = ordered[9];
  if (id === "fifty") found = ordered[49];
  if (id === "first-pr") {
    const pr = liftReport(ordered).lifts.find((l) => l.status.kind === "pr" && l.lastDate === date);
    if (pr) {
      found = [...ordered].reverse().find((s) => sessionDate(s) === date && topSets(s).get(pr.key)?.weightKg === pr.latest);
      lift = `${displayName(pr.key)}, ${Number(pr.latest.toFixed(2))} kg`;
    }
  }
  if (!found) return null;
  const sets = found.sets.filter(isWorking).length;
  return { name: found.activity.name ?? "Strength workout", date: sessionDate(found)!, detail: lift || (sets === 0 ? "" : `${sets} ${sets === 1 ? "set" : "sets"}`) };
}

export type BadgeStory =
  | { badge: Badge & { earned: true }; rule: string; session: EarnedBy | null }
  | { badge: Badge & { earned: false }; rule: string; outlook: string };

export function badgeStory(all: StrengthSession[], id: BadgeId, today: string): BadgeStory | null {
  const badge = badges(all, today).find((b) => b.id === id);
  if (!badge) return null;
  return badge.earned ? { badge, rule: RULES[id], session: earnedBy(all, id, badge.date) } : { badge, rule: RULES[id], outlook: outlook(all, badge, today) };
}
