// Today's Focus, the rings and the hero words over made-up weeks. NOW is 2026-12-02 12:00 UTC.
import { addDays } from "../../garmin/data/dates.ts";
import type { DailySummary } from "../../garmin/data/types.ts";
import { evaluateToday, dayPart, firstName, fmtClock, focusFor, greeting, heroText, ringsFor, usualBedtime } from "../index.ts";
import { blank, days, FLAT, NOW, TODAY } from "./helpers.ts";

const YESTERDAY = addDays(TODAY, -1);
const night = (date: string, at = "23:10"): Partial<DailySummary> => ({ sleepStartLocal: `${addDays(date, -1)}T${at}:00` });
function week(today: Partial<DailySummary> = {}, withTimes = true): DailySummary[] {
  const before = days(TODAY, 14, () => ({ ...FLAT, sleepScore: 80 })).map((d) => ({ ...d, ...(withTimes ? night(d.date) : {}) }));
  return [...before, { ...blank(TODAY), ...FLAT, sleepScore: 81, ...today }];
}
const focus = (summaries: DailySummary[]) => focusFor(evaluateToday(summaries, NOW), summaries);
const rings = (summaries: DailySummary[]) => ringsFor(evaluateToday(summaries, NOW), summaries);

describe("Today's Focus", () => {
  it("all clear: a harder session, the Body Battery peak and the usual bedtime", () => {
    expect(focus(week())).toEqual([
      "Good day to push.",
      "Your energy is there.",
      "Keep bed near 11:10 pm.",
    ]);
  });
  it("mostly steady: names the signal that is off and by how much", () => {
    expect(focus(week({ hrvLastNightAvg: 44 }))).toEqual([
      "A normal session is fine.",
      "Leave a little in the tank.",
      "Aim for bed by 11:10 pm.",
    ]);
  });
  it("recovery low: an easy day", () => {
    const lines = focus(week({ hrvLastNightAvg: 40, restingHeartRate: 70, sleepSeconds: 4 * 3600 }));
    expect(lines[0]).toBe("Keep training easy.");
    expect(lines).toHaveLength(3);
  });
  it("advises on a part-day signal taken from yesterday", () => {
    const list = week().map((d) => (d.date === YESTERDAY ? { ...d, avgStress: 40 } : d));
    expect(focus(list)[1]).toBe("Take a short, quiet break.");
  });
  it("keeps to three short lines, however far off the numbers are", () => {
    const off: Partial<DailySummary>[] = [{ hrvLastNightAvg: 10 }, { restingHeartRate: 99 }, { sleepSeconds: 3600 }, {}];
    const yesterday: Partial<DailySummary>[] = [{ bodyBatteryHigh: 10 }, { avgStress: 99 }, {}];
    for (const today of off) for (const before of yesterday) {
      const lines = focus(week(today).map((d) => (d.date === YESTERDAY ? { ...d, ...before } : d)));
      expect(lines.length).toBeLessThanOrEqual(3);
      for (const line of lines) expect({ line, fits: line.length <= 30 }).toEqual({ line, fits: true });
    }
  });
  it("drops the minutes from a bedtime on the hour", () => {
    expect(focus(week({}, false).map((d) => ({ ...d, ...night(d.date, "23:00") })))[2]).toBe("Keep bed near 11 pm.");
  });
  it("is hidden when there is only one thing to say", () => {
    // A clear day with no Body Battery, no sleep times and no sleep band: only the first line is left.
    const list = week({}, false).map((d) => ({ ...d, bodyBatteryHigh: null, sleepSeconds: d.date === TODAY ? d.sleepSeconds : null }));
    expect(evaluateToday(list, NOW)!.verdict.kind).toBe("clear");
    expect(focus(list)).toEqual([]);
  });
  it("without sleep times, aims for the usual sleep instead", () => {
    expect(focus(week({}, false))[2]).toBe("Aim for 7h 00m of sleep.");
  });
  it("is empty without a verdict or when the numbers are old", () => {
    expect(focus([])).toEqual([]);
    expect(focus(week().map((d) => ({ ...d, date: addDays(d.date, -3) })))).toEqual([]);
  });
  it("takes the median bedtime across midnight", () => {
    const list = days(TODAY, 7, (i) => ({})).map((d, i) => ({ ...d, ...night(d.date, ["23:50", "00:10", "23:40", "00:20", "00:00", "23:30", "00:30"][i]) }));
    expect(usualBedtime(list, TODAY)).toBe(0);
    expect(usualBedtime(list.slice(1), TODAY)).toBeNull();
    expect(fmtClock(0)).toBe("12:00 am");
  });
});

describe("rings", () => {
  it("gives Sleep, Body Battery and Stress, each against the usual", () => {
    expect(rings(week()).map((r) => [r.name, r.value, r.line])).toEqual([["Sleep", 81, "Within typical"], ["Body Battery", 80, "Within typical"], ["Stress", 30, "Within typical"]]);
  });
  it("says how far outside the usual, and speaks value, delta and context", () => {
    const list = week({ sleepScore: 69 }).map((d) => (d.date === YESTERDAY ? { ...d, avgStress: 40 } : d));
    const [sleep, , stress] = rings(list);
    expect(sleep!.line).toBe("6 well below typical"); // the band is 75 to 85: 6 is past a half-width
    expect(sleep!.spoken).toBe("Sleep. 69. 6 well below typical. Sleep score, 7h 00m asleep");
    expect(stress!.line).toBe("7 well above typical");
    expect(stress!.spoken).toBe("Stress. 40. 7 well above typical. Average stress, yesterday");
  });
  it("marks only the bad direction as off", () => {
    const list = week({ sleepScore: 69 }).map((d) => (d.date === YESTERDAY ? { ...d, avgStress: 20, bodyBatteryHigh: 48 } : d));
    expect(rings(list).map((r) => [r.line, r.level])).toEqual([["6 well below typical", "bad"], ["27 well below typical", "bad"], ["7 below typical", "good"]]);
  });
  it("has no value without data", () => {
    expect(ringsFor(null, []).map((r) => r.spoken)).toEqual(["Sleep. No data. Sleep score", "Body Battery. No data. Daily peak", "Stress. No data. Average stress"]);
  });
});

describe("hero words", () => {
  it("splits the day into four parts and greets by them", () => {
    const hours = [0, 4, 5, 11, 12, 16, 17, 19, 20, 23];
    expect(hours.map(dayPart)).toEqual(["night", "night", "morning", "morning", "afternoon", "afternoon", "evening", "evening", "night", "night"]);
    expect(hours.map(greeting)).toEqual(["Good evening", "Good evening", "Good morning", "Good morning", "Good afternoon", "Good afternoon", "Good evening", "Good evening", "Good evening", "Good evening"]);
  });
  it("uses a first name only from a real name", () => {
    expect(firstName("Irfan Chohdry")).toBe("Irfan");
    for (const handle of ["irfanbuild", "irfan_c 85", "a1b2c3d4-0000-4000-8000-000000000000", "me@example.com", ""]) expect(firstName(handle)).toBeNull();
  });
  it("gives one headline and one short line per verdict", () => {
    const hero = (s: DailySummary[]) => heroText(evaluateToday(s, NOW)!.verdict);
    const all = [hero(week()), hero(week({ hrvLastNightAvg: 44 })), hero(week({ hrvLastNightAvg: 40, restingHeartRate: 70, sleepSeconds: 4 * 3600 }))];
    expect(all).toEqual([
      { headline: "Your body is ready.", line: "5 of 5 signals are in your usual or better." },
      { headline: "Mostly steady today.", line: "1 of 5 signals is off your usual." },
      { headline: "Take it gently today.", line: "3 of 5 signals are off your usual." },
    ]);
    for (const h of [...all, hero([...week().slice(-1)])]) expect(h.line.length).toBeLessThanOrEqual(60);
  });
});
