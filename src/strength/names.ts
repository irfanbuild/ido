// Garmin exercise keys ("CATEGORY/NAME") to short display names.
export const UNLABELLED = "Unlabelled";

const NAMES: Record<string, string> = {
  "BENCH_PRESS/BARBELL_BENCH_PRESS": "Bench press",
  "BENCH_PRESS/DUMBBELL_BENCH_PRESS": "DB bench press",
  "BENCH_PRESS/INCLINE_DUMBBELL_BENCH_PRESS": "Incline DB press",
  "BENCH_PRESS/INCLINE_BARBELL_BENCH_PRESS": "Incline bench press",
  "SQUAT/BARBELL_BACK_SQUAT": "Back squat",
  "SQUAT/BARBELL_FRONT_SQUAT": "Front squat",
  "SQUAT/GOBLET_SQUAT": "Goblet squat",
  "DEADLIFT/BARBELL_DEADLIFT": "Deadlift",
  "DEADLIFT/ROMANIAN_DEADLIFT": "Romanian deadlift",
  "ROW/BARBELL_ROW": "Barbell row",
  "ROW/DUMBBELL_ROW": "DB row",
  "ROW/SEATED_CABLE_ROW": "Cable row",
  "SHOULDER_PRESS/BARBELL_SHOULDER_PRESS": "Overhead press",
  "SHOULDER_PRESS/DUMBBELL_SHOULDER_PRESS": "DB shoulder press",
  "PULL_UP/LAT_PULLDOWN": "Lat pulldown",
  "LEG_PRESS/LEG_PRESS": "Leg press",
};

export const titleCase = (s: string): string =>
  s.toLowerCase().split(/[_\s]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

// Sets Garmin did not label: no key, or an UNKNOWN category.
export function isUnlabelled(key: string | null): boolean {
  return key === null || key.split("/")[0] === "UNKNOWN";
}

export const hasTableName = (key: string): boolean => key in NAMES;
// The table first, then the exercise name (the part after the category) in title case.
export function displayName(key: string): string {
  return NAMES[key] ?? titleCase(key.includes("/") ? key.slice(key.indexOf("/") + 1) : key);
}

// An exercise key as a route segment, and back: keys carry a "/".
export const liftSlug = (key: string): string => key.replace("/", "~");
export const liftKey = (slug: string): string => slug.replace("~", "/");
