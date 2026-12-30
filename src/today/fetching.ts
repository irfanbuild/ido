// The "Fetching your data" panel on Today during the first sync: one row per group of what the first pass
// loads, each with its own state. Pure; the session reports the progress (`FirstSync`), this words it.
import type { FirstSync } from "../session/session.ts";
import type { CardKey } from "../prefs/todayCards.ts";
import { TILE_TITLES, type Tile } from "./tiles.ts";

export type MetricKey = "days" | "workouts";
export type MetricState = "waiting" | "loading" | "done" | "failed";
export interface MetricRow { key: MetricKey; label: string; state: MetricState; detail: string }

export const FETCHING_TITLE = "Fetching your data";
export const FAILED_TITLE = "Could not finish fetching";
export const UP_TO_DATE_TEXT = "Up to date";
export const UP_TO_DATE_MS = 1800; // how long it stays after the last day is in, before it fades

// What each row of the panel is called, in the order the panel lists them.
export const METRIC_LABELS: Record<MetricKey, string> = { days: "Sleep, heart, stress and steps", workouts: "Workouts" };

// One plain short reason for a stopped run, from the typed error's name (src/garmin/auth). Never repeats a
// token, address or the error's own text.
export function shortReason(error: unknown): string {
  switch (error instanceof Error ? error.name : "") {
    case "NotSignedIn": return "Signed out";
    case "Network": return "No connection";
    case "RateLimited": case "Blocked": case "HostNotAllowed": return "Garmin is limiting requests";
    default: return "Garmin did not answer";
  }
}

// Sleep, heart, stress and steps arrive together, day by day (one request set per day), so they are one row that
// moves with the days in. The workout list is asked for before the first day: that row finishes first, and until
// it does the days wait. A stopped run turns every row that is not done into a failure with the reason.
export function fetchingRows(p: FirstSync, error?: unknown): MetricRow[] {
  const reason = shortReason(error);
  const listIn = p.workouts !== null || p.done > 0; // a count of 0 is still an answer
  const stopped = p.failed === true;
  const workouts = p.workouts ?? 0;
  const row = (key: MetricKey, state: MetricState, detail: string): MetricRow => ({ key, label: METRIC_LABELS[key], state, detail });
  const count = `${p.done} of ${p.total} days`;
  const days = p.done >= p.total ? row("days", "done", count) : stopped ? row("days", "failed", reason) : listIn ? row("days", "loading", count) : row("days", "waiting", "Waiting");
  const list = listIn ? row("workouts", "done", workouts === 0 ? "None found" : workouts === 1 ? "1 workout" : `${workouts} workouts`)
    : stopped ? row("workouts", "failed", reason) : row("workouts", "loading", "Looking");
  return [days, list];
}

// A tile whose data is still on its way: its name and a quiet "Loading", never "no data".
export function loadingTile(key: CardKey): Tile {
  const title = TILE_TITLES[key];
  return { key, title, value: "", unit: "", words: "Loading…", level: "neutral", spark: null, trend: "", target: null, spoken: `${title}. Loading` };
}
