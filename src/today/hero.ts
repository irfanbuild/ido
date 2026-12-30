// The words at the top of Today: greeting, first name and one headline for the verdict. Pure.
import { formatDay, type Verdict } from "./rules.ts";

export type DayPart = "morning" | "afternoon" | "evening" | "night";
// The part of the day by the phone's clock, for the greeting and the sky: morning from 05:00, afternoon
// from 12:00, evening from 17:00, night from 20:00.
export const dayPart = (hour: number): DayPart => (hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : hour >= 17 && hour < 20 ? "evening" : "night");

// "Good night" is a goodbye, so the night greets as the evening does.
export const GREETINGS: Record<DayPart, string> = { morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening", night: "Good evening" };
export const greeting = (hour: number): string => GREETINGS[dayPart(hour)];

// Garmin's displayName is often a handle or an id. Only two or more words made of letters count as a
// real name; then the first word is the first name. Anything else: no name.
export function firstName(displayName: string): string | null {
  const words = displayName.trim().split(/\s+/);
  if (words.length < 2 || !words.every((w) => /^\p{L}[\p{L}'’-]*\.?$/u.test(w))) return null;
  const first = words[0]!.replace(/\.$/, "");
  return first.length < 2 ? null : first.charAt(0).toUpperCase() + first.slice(1);
}

export interface Hero { headline: string; line: string }

// One headline and one short line (60 characters at most). Which signals are off, and what to do about it,
// belongs to Today's Focus.
export function heroText(verdict: Verdict): Hero {
  const { kind, scored, off } = verdict;
  const count = `${off.length} of ${scored} signals ${off.length === 1 ? "is" : "are"} off your usual.`;
  switch (kind) {
    case "clear": return { headline: "Your body is ready.", line: `${scored} of ${scored} signals are in your usual or better.` };
    case "steady": return { headline: "Mostly steady today.", line: count };
    case "low": return { headline: "Take it gently today.", line: count };
    case "insufficient": return { headline: verdict.headline, line: "iDo needs about a week of data." };
  }
}

// Numbers older than yesterday say nothing about today, so the hero only says how old they are.
export const staleHero = (shown: string): Hero => ({ headline: `Your last numbers are from ${formatDay(shown)}.`, line: "Sync when you can to see today." });
