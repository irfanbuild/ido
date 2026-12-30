// The four card lines, text only. The week in progress never breaks the streak.
import { addDays } from "../garmin/data/dates.ts";
import type { StrengthSession } from "../garmin/data/types.ts";
import { streakAt, WEEKLY_TARGET } from "./weeks.ts";

export type CardKind = "safe" | "toGo" | "unreachable" | "start";
export interface CardLine { kind: CardKind; text: string; sessions: number; daysLeft: number; toGo: number }

// Days left in the week counting today (Sunday: 1). At most one session a day is assumed when asking
// whether the target is still reachable.
export function card(all: StrengthSession[], today: string): CardLine {
  const { currentWeek, currentHit, completed } = streakAt(all, today);
  const sessions = currentWeek.sessions;
  const daysLeft = Math.round((Date.parse(`${addDays(currentWeek.end, 1)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const toGo = Math.max(0, WEEKLY_TARGET - sessions);
  const base = { sessions, daysLeft, toGo };
  if (currentHit) return { kind: "safe", text: "Streak safe this week.", ...base };
  let before = 0; // streak of completed weeks
  for (let i = completed.length - 1; i >= 0 && completed[i]!.sessions >= WEEKLY_TARGET; i--) before++;
  if (before === 0) return { kind: "start", text: `Start a streak: ${WEEKLY_TARGET} sessions in a week.`, ...base };
  if (toGo <= daysLeft) return { kind: "toGo", text: `${sessions} of ${WEEKLY_TARGET} this week. ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left, ${toGo} to go.`, ...base };
  return { kind: "unreachable", text: `This week can't reach ${WEEKLY_TARGET} now. Your streak resets Monday; the next one starts then.`, ...base };
}
