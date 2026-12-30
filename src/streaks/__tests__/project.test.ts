// The badge screen's projection from the recent pace.
import { addDays } from "../../garmin/data/dates.ts";
import { BENCH, session, set } from "../../strength/__fixtures__/sessions.ts";
import { badgeStory, isBadgeId, NOT_ENOUGH_RECENT, pace, type BadgeStory } from "../index.ts";

const MON = "2026-10-05";
const at = (date: string, kg = 40, sets = 1) => session(`${date}T18:00:00`, Array.from({ length: sets }, () => set(BENCH, kg, 5)));
// `counts[w]` sessions in week w from MON, on Monday onwards.
const weekly = (counts: number[], sets: (w: number) => number = () => 1) =>
  counts.flatMap((n, w) => Array.from({ length: n }, (_, d) => at(addDays(MON, 7 * w + d), 40, sets(w))));
const outlookOf = (story: BadgeStory | null) => (story && "outlook" in story ? story.outlook : null);
const lastDay = (weeks: number) => addDays(MON, 7 * weeks - 1);

describe("badge projection", () => {
  it("counts the pace over 28 days, or since a more recent first session", () => {
    expect(pace(weekly([3, 3, 3, 3, 3, 3]), lastDay(6))).toBe(3);
    expect(pace(weekly([3]), lastDay(1))).toBe(3);
    expect(pace([], MON)).toBe(0);
  });
  it("dates a count badge from the sessions left at that pace", () => {
    // 36 sessions in 12 weeks: 14 more at 3 a week is 33 days.
    const story = badgeStory(weekly(Array(12).fill(3)), "fifty", lastDay(12));
    expect(outlookOf(story)).toBe(`At your pace of 3 sessions a week, about 5 weeks: around 29 Jan.`);
  });
  it("says so when there is nothing recent to project from", () => {
    for (const id of ["fifty", "steady", "volume-doubled", "first-pr"] as const) {
      expect(outlookOf(badgeStory(weekly([3, 3]), id, lastDay(8)))).toBe(NOT_ENOUGH_RECENT);
      expect(outlookOf(badgeStory([], id, MON))).toBe(NOT_ENOUGH_RECENT);
    }
  });
  it("Steady: the first Sunday that gives 7 hits in 8 if each week from now hits", () => {
    // Weeks hit: no, then five yes. Today is the Monday of week 7: weeks 7 and 8 make 7 of 8.
    const s = [...weekly([1, 3, 3, 3, 3, 3]), at(addDays(MON, 42))];
    expect(outlookOf(badgeStory(s, "steady", addDays(MON, 42)))).toBe("With 3 sessions every week from now, it unlocks around 29 Nov.");
  });
  it("Steady: not on track under 3 a week", () => {
    expect(outlookOf(badgeStory(weekly([2, 2, 2, 2]), "steady", lastDay(4)))).toBe("At your pace of 2 sessions a week you are not on track: it needs 3 a week.");
  });
  it("Volume doubled: from the rise between the last two blocks of 4 full weeks", () => {
    // 3 sets a session for 4 weeks, then 4: the mean rose by a third of the first week over 4 weeks.
    const s = weekly(Array(8).fill(3), (w) => (w < 4 ? 3 : 4));
    expect(outlookOf(badgeStory(s, "volume-doubled", lastDay(8)))).toBe("At your recent rise in weekly volume, about 8 weeks: around 24 Jan.");
    expect(outlookOf(badgeStory(weekly(Array(8).fill(3)), "volume-doubled", lastDay(8)))).toMatch(/has not risen/);
    expect(outlookOf(badgeStory(weekly(Array(4).fill(3)), "volume-doubled", lastDay(4)))).toMatch(/^Not enough data/);
  });
  it("Volume doubled skips empty weeks: they are no data, not zero", () => {
    const s = weekly([3, 0, 3, 3], () => 1);
    const story = badgeStory(s, "volume-doubled", lastDay(5)); // week 5 is empty too
    expect(story?.badge).toMatchObject({ earned: false, current: 1 });
    expect(outlookOf(story)).toMatch(/^Not enough data/);
  });
  it("knows only its own badge names", () => {
    expect(["ten", "toString", "__proto__", "nope"].map(isBadgeId)).toEqual([true, false, false, false]);
  });
  it("an earned badge gives the date and the session that earned it", () => {
    const s = weekly([3, 3, 3, 3]);
    expect(badgeStory(s, "ten", lastDay(4))).toMatchObject({ badge: { earned: true, date: "2026-10-26" }, session: { date: "2026-10-26", detail: "1 set" } });
    const pr = [at("2026-10-05", 40), at("2026-10-07", 40), at("2026-10-09", 45)];
    expect(badgeStory(pr, "first-pr", "2026-10-09")).toMatchObject({ badge: { earned: true }, session: { date: "2026-10-09", detail: "Bench press, 45 kg" } });
  });
});
