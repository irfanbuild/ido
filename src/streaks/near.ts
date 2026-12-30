// The Streak tile's one line of interpretation: the badge that is closest and what is left of it. Only badges
// a number of sessions can finish count: Ten and Fifty sessions, and Steady when this week decides it.
// Pure; rules in docs/today.md.
import type { StrengthSession } from "../garmin/data/types.ts";
import { badges, STEADY_HITS, STEADY_WINDOW } from "./badges.ts";
import { card } from "./card.ts";
import { hit, streakAt, WEEKLY_TARGET } from "./weeks.ts";

export const NEAR_SESSIONS = WEEKLY_TARGET; // a week's worth of sessions, or less, is near
export const STEADY_PENDING = "Steady is yours when this week ends.";

const from = (n: number, name: string): string => `${n} ${n === 1 ? "session" : "sessions"} from ${name}`;

// Null when nothing is near, and the tile then says the card line.
export function nearBadge(all: StrengthSession[], today: string): string | null {
  const open = badges(all, today).filter((b) => !b.earned);
  const near: { left: number; line: string }[] = [];
  for (const b of open) {
    if (b.id !== "ten" && b.id !== "fifty") continue;
    const left = b.target - b.current;
    if (left <= NEAR_SESSIONS) near.push({ left, line: from(left, b.name) });
  }
  if (open.some((b) => b.id === "steady")) {
    // Steady counts completed weeks: the 7 behind us and this one make the window of 8.
    const before = streakAt(all, today).completed.slice(1 - STEADY_WINDOW);
    if (before.length === STEADY_WINDOW - 1 && before.filter(hit).length >= STEADY_HITS - 1) {
      const { toGo, daysLeft } = card(all, today);
      if (toGo === 0) near.push({ left: 0, line: STEADY_PENDING });
      else if (toGo <= daysLeft) near.push({ left: toGo, line: from(toGo, "Steady") });
    }
  }
  return near.sort((a, b) => a.left - b.left)[0]?.line ?? null;
}
