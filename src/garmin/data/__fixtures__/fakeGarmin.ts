// A fake authedFetch that serves made-up data for any date, on a fake clock.
import { addDays, eachDate } from "../dates.ts";
import type { Clock } from "../requester.ts";
import * as raw from "./raw.ts";

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

export function fakeClock(startMs: number): Clock & { time: number; sleeps: number[] } {
  const c = { time: startMs, sleeps: [] as number[], now: () => c.time, sleep: async (ms: number) => { c.sleeps.push(ms); c.time += ms; } };
  return c;
}

// Every third day from 2026-09-04 has a strength session. 2026-10-10 has every field missing.
export const MISSING_DAY = "2026-10-10";
export const strengthDays = (from: string, to: string): string[] => eachDate(from, to).filter((d) => eachDate("2026-09-04", d).length % 3 === 1);
export const activityIdOf = (date: string): number => Number(date.replaceAll("-", ""));

export interface FakeOptions {
  // Return a response or throw to replace the normal answer to the n-th call (from 1).
  override?: (path: string, n: number) => Response | undefined;
}
export function fakeGarmin(clock: Clock, o: FakeOptions = {}) {
  const calls: { path: string; at: number }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  async function authedFetch(path: string): Promise<Response> {
    calls.push({ path, at: clock.now() });
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await Promise.resolve();
      await Promise.resolve();
      const over = o.override?.(path, calls.length);
      if (over) return over;
      const url = new URL(path, "https://connectapi.garmin.com");
      const date = url.searchParams.get("calendarDate") ?? url.searchParams.get("date") ?? /\/(?:hrv|trainingreadiness)\/(\d{4}-\d{2}-\d{2})/.exec(path)?.[1] ?? "";
      const missing = date === MISSING_DAY;
      if (path.startsWith("/activitylist-service/")) {
        const from = url.searchParams.get("startDate")!;
        const to = url.searchParams.get("endDate")!;
        return json(strengthDays(from, to).map((d) => ({
          ...raw.ACTIVITIES[0], activityId: activityIdOf(d), startTimeGMT: `${d} 17:30:00`, startTimeLocal: `${d} 19:30:00`,
        })));
      }
      if (path.includes("/exerciseSets")) return json(raw.SETS);
      if (path.startsWith("/usersummary-service/")) return json(missing ? raw.USER_SUMMARY_MISSING : { ...raw.USER_SUMMARY, totalSteps: 1000 + Number(date.slice(8)) });
      if (path.startsWith("/sleep-service/")) return json(missing ? raw.SLEEP_MISSING : raw.SLEEP);
      if (path.startsWith("/metrics-service/metrics/trainingreadiness/")) return missing ? new Response(null, { status: 204 }) : json(raw.READINESS);
      if (path.startsWith("/hrv-service/")) return missing ? new Response(null, { status: 404 }) : json(raw.HRV);
      return new Response("unexpected", { status: 500 });
    } finally { inFlight--; }
  }
  return { authedFetch, calls, get maxInFlight() { return maxInFlight; }, dates: (p: string) => /\d{4}-\d{2}-\d{2}/.exec(p)?.[0] ?? "", addDays };
}
