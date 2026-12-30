import { BENCH, history, OWNER_RANGE, ownerFixture, ROW, session, set, SQUAT } from "../__fixtures__/sessions.ts";
import { chartSummary, displayName, flatRun, headline, liftHistory, liftKey, liftReport, liftSlug, liftStatus, mondayOf, insight, rangeEnding, setVolume, summarize, tonnes, weeklyVolumes, type Week } from "../index.ts";

const RANGE = { from: "2026-01-01", to: "2026-12-31" };
const week = (volumeKg: number, full = true): Week => ({ start: "2026-01-05", end: "2026-01-11", full, volumeKg, sessions: 1 });

describe("volume", () => {
  it("is weight times reps for working sets only", () => {
    expect(setVolume(set(BENCH, 40, 10))).toBe(400);
    expect(setVolume(set(BENCH, null, 12))).toBe(0); // bodyweight
    expect(setVolume(set(BENCH, 40, null))).toBe(0);
    const w = weeklyVolumes([session("2026-01-05T18:00:00", [set(BENCH, 40, 10), set(BENCH, 40, 10, "REST"), set(null, null, 12), set(BENCH, 40, null)])], { from: "2026-01-05", to: "2026-01-11" });
    expect(w).toHaveLength(1);
    expect(w[0]!.volumeKg).toBe(400);
  });
  it("counts sets with missing reps", () => {
    const p = summarize([session("2026-01-05T18:00:00", [set(BENCH, 40, null), set(BENCH, 40, 5), set(BENCH, 40, null, "REST")])], RANGE);
    expect(p.missingReps).toBe(1);
  });
});

describe("weeks", () => {
  it("puts Sunday 23:30 and Monday 00:10 local in different weeks, whatever the zone", () => {
    const old = process.env.TZ;
    for (const tz of ["Pacific/Kiritimati", "America/Los_Angeles"]) {
      process.env.TZ = tz;
      const w = weeklyVolumes([session("2026-09-13T23:30:00", [set(BENCH, 10, 10)]), session("2026-09-14T00:10:00", [set(BENCH, 20, 10)])], { from: "2026-09-07", to: "2026-09-20" });
      expect(w.map((x) => [x.start, x.volumeKg])).toEqual([["2026-09-07", 100], ["2026-09-14", 200]]);
    }
    process.env.TZ = old;
  });
  it("marks part weeks at both ends and fills empty weeks", () => {
    const w = weeklyVolumes([], { from: "2026-09-04", to: "2026-12-02" });
    expect(w[0]).toMatchObject({ start: "2026-08-31", full: false });
    expect(w[1]).toMatchObject({ start: "2026-09-07", full: true });
    expect(w[w.length - 2]).toMatchObject({ start: "2026-11-23", full: true });
    expect(w[w.length - 1]).toMatchObject({ start: "2026-11-30", full: false });
    expect(w).toHaveLength(14);
    expect(mondayOf("2026-09-13")).toBe("2026-09-07");
  });
  it("counts a week as full when the range starts on its Monday and ends on its Sunday", () => {
    expect(weeklyVolumes([], { from: "2026-09-07", to: "2026-09-13" })).toMatchObject([{ full: true }]);
  });
  it("ignores sessions outside the range or without a local start", () => {
    const w = weeklyVolumes([session("2026-08-01T10:00:00", [set(BENCH, 10, 10)]), { ...session("2026-09-08T10:00:00", [set(BENCH, 10, 10)]), activity: { id: 9, name: null, startUtc: null, startLocal: null, type: null, durationSeconds: null, calories: null, avgHeartRate: null } }], { from: "2026-09-07", to: "2026-09-13" });
    expect(w[0]!.volumeKg).toBe(0);
  });
});

describe("headline", () => {
  const h = (first: number, last: number) => headline([week(first), week(5), week(last)]);
  it("has the four bands and their edges", () => {
    expect(h(100, 200).kind).toBe("doubled");
    expect(h(100, 199).text).toBe("Your weekly volume is up 99%.");
    expect(h(100, 110).text).toBe("Your weekly volume is up 10%.");
    expect(h(100, 109).kind).toBe("steady");
    expect(h(100, 91).kind).toBe("steady");
    expect(h(100, 90).text).toBe("Your weekly volume is down 10%.");
    expect(h(100, 89).text).toBe("Your weekly volume is down 11%.");
    expect(h(10, 11).kind).toBe("up"); // exactly 1.1
    expect(h(10, 9).kind).toBe("down"); // exactly 0.9
    expect(h(100, 100).text).toBe("Your weekly volume has held steady.");
    expect(h(100, 0).text).toBe("Your weekly volume is down 100%.");
  });
  it("needs 3 full weeks and a first week with volume", () => {
    expect(headline([week(1), week(2)]).kind).toBe("notEnough");
    expect(headline([week(1), week(2), week(3, false)]).kind).toBe("notEnough");
    expect(headline([week(0), week(2), week(3)]).kind).toBe("notEnough");
  });
  it("uses the first and last full weeks, not part weeks", () => {
    expect(headline([week(1, false), week(10), week(5), week(20), week(99, false)]).kind).toBe("doubled");
  });
});

describe("lift status", () => {
  it("PR: latest is above every earlier session", () => expect(liftStatus([40, 45, 42, 50])).toEqual({ kind: "pr" }));
  it("PR wins over up", () => expect(liftStatus([40, 40, 40, 40, 42.5]).kind).toBe("pr"));
  it("PR needs to beat the weight from before the range too", () => {
    expect(liftStatus([40, 45, 50], 55).kind).toBe("up");
    expect(liftStatus([40, 45, 50], 47.5).kind).toBe("pr");
  });
  it("up, down and steady compare the first and latest of the range", () => {
    expect(liftStatus([40, 52.5, 52.5, 50, 50]).kind).toBe("up"); // a dip at the end is not down
    expect(liftStatus([50, 55, 55, 45]).kind).toBe("down");
    expect(liftStatus([50, 55, 55, 50]).kind).toBe("steady");
  });
  it("a change that rounds to 0% is steady", () => expect(liftStatus([200, 210, 200.5]).kind).toBe("steady"));
  it("counts the sessions at the latest weight", () => expect(flatRun([1, 2, 2, 2])).toBe(3));
});

describe("insight", () => {
  const flat = (key: string, n: number, start?: string) => history(key, [30, ...Array(n).fill(40)], start);
  it("picks the longest run", () => {
    const { lifts } = liftReport([...flat(BENCH, 4), ...flat(SQUAT, 6)]);
    expect(insight(lifts)).toBe("Back squat has stayed at 40 kg for 6 sessions.");
  });
  it("breaks a tie by the most recent session", () => {
    const { lifts } = liftReport([...flat(BENCH, 5, "2026-03-02"), ...flat(ROW, 5, "2026-02-02")]);
    expect(insight(lifts)).toMatch(/^Bench press has stayed at 40 kg for 5 sessions/);
  });
  it("is null when nothing is flat", () => expect(insight(liftReport(history(BENCH, [40, 45, 50])).lifts)).toBeNull());
});

describe("names", () => {
  it("uses the table, then the title-cased exercise name, and lists the fallbacks", () => {
    expect(displayName(BENCH)).toBe("Bench press");
    expect(displayName("CURL/ALTERNATING_DUMBBELL_CURL")).toBe("Alternating Dumbbell Curl");
    const key = "CURL/EZ_BAR_CURL";
    const r = liftReport(history(key, [20, 22.5, 25]));
    expect(r.lifts[0]!.name).toBe("Ez Bar Curl");
    expect(r.fallbackKeys).toEqual([key]);
  });
  it("lists fallback keys, including a bodyweight only one that is not a lift", () => {
    const r = liftReport([session("2026-01-05T18:00:00", [set("CURL/HAMMER_CURL", 12, 10), set("PUSH_UP/DIAMOND_PUSH_UP", null, 15), set("CURL/SKIPPED", 5, 5, "REST")])]);
    expect(r.lifts.map((l) => l.name)).toEqual(["Hammer Curl"]);
    expect(r.fallbackKeys).toEqual(["CURL/HAMMER_CURL", "PUSH_UP/DIAMOND_PUSH_UP"]);
  });
  it("shows unlabelled sets as one row that counts towards volume and is never a lift", () => {
    const s = [1, 2, 3, 4].map((d) => session(`2026-01-0${d + 4}T18:00:00`, [set(null, 20, 10), set("UNKNOWN/UNKNOWN", 30, 10), set(BENCH, 40, 5)]));
    const p = summarize(s, RANGE);
    expect(p.unlabelled).toEqual({ name: "Unlabelled", sets: 8, volumeKg: 2000 });
    expect(p.lifts.map((l) => l.name)).toEqual(["Bench press"]);
    expect(p.weeks.reduce((n, w) => n + w.volumeKg, 0)).toBe(4 * 700);
    expect(p.fallbackKeys).toEqual([]);
  });
});

describe("owner fixture", () => {
  const p = summarize(ownerFixture(), OWNER_RANGE);
  it("matches the weekly volumes", () => {
    const full = p.weeks.filter((w) => w.full);
    expect(full).toHaveLength(12);
    expect(tonnes(full[0]!.volumeKg)).toBe("8.5");
    expect(full[0]!.volumeKg).toBeCloseTo(8500, 6);
    expect(full[11]!.volumeKg).toBeCloseTo(18800, 6);
    expect(p.sessionCount).toBe(36);
  });
  it("says doubled and observes the 13 session flat lift", () => {
    expect(p.headline).toMatchObject({ kind: "doubled", text: "Your weekly volume has doubled." });
    expect(p.insight).toBe("Bench press has stayed at 40 kg for 13 sessions.");
  });
  it("gives one steady flat, one PR and one down", () => {
    expect(Object.fromEntries(p.lifts.map((l) => [l.name, l.status]))).toEqual({ "Bench press": { kind: "up" }, "Back squat": { kind: "pr" }, "Barbell row": { kind: "down" } });
    expect(chartSummary(p.weeks)).toContain("2026-09-07 8.5, ");
  });
  it("ranges end today", () => expect(rangeEnding("2026-12-02", "month")).toEqual({ from: "2026-11-03", to: "2026-12-02" }));
});

describe("lift history", () => {
  const all = [
    session("2026-10-05T18:00:00", [set(ROW, 55, 5)]),
    session("2026-11-02T18:00:00", [set(ROW, 50, 8), set(ROW, 50, 6), set(ROW, 40, 10), set(ROW, 60, 5, "REST"), set(BENCH, 40, 5)]),
    session("2026-11-09T18:00:00", [set(ROW, 57.5, 3), set(ROW, 57.5, 4)]),
    session("2026-11-16T18:00:00", [set(ROW, null, 12)]),
  ];
  const range = { from: "2026-11-01", to: "2026-12-02" };
  it("gives each session's top set, sets, volume and PR, judged over all history", () => {
    expect(liftHistory(all, ROW, range).map(({ id: _id, ...s }) => s)).toEqual([
      { date: "2026-11-02", weightKg: 50, reps: 8, sets: 3, volumeKg: 1100, pr: false },
      { date: "2026-11-09", weightKg: 57.5, reps: 4, sets: 2, volumeKg: 402.5, pr: true },
    ]);
  });
  it("the first session ever is not a PR", () => expect(liftHistory(all, BENCH, range).map((s) => s.pr)).toEqual([false]));
  it("turns a key into a route segment and back", () => {
    expect(liftSlug(ROW)).toBe("ROW~BARBELL_ROW");
    expect(liftKey(liftSlug(ROW))).toBe(ROW);
  });
});

describe("weeks without data", () => {
  // Week w from Monday 2026-10-05, `kg` lifted 10 times; null is a week with no session.
  const weeks = (loads: (number | null)[]) => {
    const to = new Date(Date.parse("2026-10-05T00:00:00Z") + (loads.length * 7 - 1) * 86_400_000).toISOString().slice(0, 10);
    const sessions = loads.flatMap((kg, w) => (kg === null ? [] : [session(`${new Date(Date.parse("2026-10-05T00:00:00Z") + w * 7 * 86_400_000).toISOString().slice(0, 10)}T18:00:00`, [set(BENCH, kg, 10)])]));
    return summarize(sessions, { from: "2026-10-05", to });
  };
  it("an empty first week is skipped", () => expect(weeks([null, 100, 100, 120]).headline.text).toBe("Your weekly volume is up 20%."));
  it("an empty last week is no data, not down 100%", () => expect(weeks([100, 100, 120, null]).headline.text).toBe("Your weekly volume is up 20%."));
  it("gaps do not count towards the 3 weeks", () => {
    expect(weeks([100, null, null, 120]).headline).toEqual({ kind: "notEnough", text: "Not enough data" });
    expect(weeks([100, null, 110, null, 120]).headline.kind).toBe("up");
    expect(chartSummary(weeks([100, null, 110, null, 120]).weeks)).toContain("2026-10-12 no data");
  });
});

describe("lifts with few sessions", () => {
  it("a PR needs 3 sessions of the lift, counting those before the range", () => {
    const prs = (kgs: number[]) => liftHistory(history(BENCH, kgs), BENCH, { from: "2026-01-01", to: "2026-12-31" }).map((s) => s.pr);
    expect(prs([40, 45])).toEqual([false, false]);
    expect(prs([40, 45, 50])).toEqual([false, false, true]);
    expect(liftReport(history(BENCH, [40, 45, 50])).lifts[0]!.status.kind).toBe("pr");
    const split = history(BENCH, [40, 42.5, 45, 50]); // one a day from 5 January
    expect(summarize(split, { from: "2026-01-07", to: "2026-01-08" }).lifts[0]!.status.kind).toBe("pr");
  });
  const report = (kgs: number[]) => liftReport(history(BENCH, kgs)).lifts[0]!;
  it("one session is listed with no trend", () => expect(report([40]).status).toEqual({ kind: "none" }));
  it("two sessions have a trend", () => {
    expect(report([40, 45]).status.kind).toBe("up"); // no PR before the third session
    expect(report([45, 40]).status.kind).toBe("down");
    expect(report([45, 45]).status.kind).toBe("steady");
  });
});
