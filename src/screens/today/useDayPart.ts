// The part of the day by the phone's clock. Read when Home mounts, once a minute after that and when the
// app comes back to the front, so a screen left open moves on without reading the clock on every render.
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { dayPart, type DayPart } from "../../today/index.ts";

export const DAY_PART_CHECK_MS = 60_000;

export function useDayPart(now: () => number): DayPart {
  const clock = useRef(now);
  clock.current = now;
  const [part, setPart] = useState<DayPart>(() => dayPart(new Date(now()).getHours()));
  useEffect(() => {
    const check = (): void => { setPart(dayPart(new Date(clock.current()).getHours())); };
    const timer = setInterval(check, DAY_PART_CHECK_MS);
    const sub = AppState.addEventListener("change", (next) => { if (next === "active") check(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
  return part;
}
