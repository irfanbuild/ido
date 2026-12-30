import { history, BENCH, ownerFixture } from "../../strength/__fixtures__/sessions.ts";
import { addDays } from "../../garmin/data/dates.ts";
import { badges, card, FIFTY_SESSIONS, streakAt, TEN_SESSIONS, WEEKLY_TARGET, weeksUpTo, type Badge } from "../index.ts";
import { MON, plain, weekly } from "../__fixtures__/weeks.ts";

const badge = (all: Parameters<typeof badges>[0], today: string, id: string): Badge => badges(all, today).find((b) => b.id === id)!;
const week = (n: number) => addDays(MON, 7 * n); // Monday of week n (0-based)

describe("weeks", () => {
  it("target is 3", () => expect(WEEKLY_TARGET).toBe(3));
  it("puts Sunday 23:30 and Monday 00:10 local in different weeks, whatever the zone", () => {
    const old = process.env.TZ;
    for (const tz of ["Pacific/Kiritimati", "America/Los_Angeles"]) {
      process.env.TZ = tz;
      const w = weeksUpTo([plain("2026-09-13", "23:30:00"), plain("2026-09-14", "00:10:00")], "2026-09-20");
      expect(w.map((x) => [x.start, x.sessions])).toEqual([["2026-09-07", 1], ["2026-09-14", 1]]);
    }
    process.env.TZ = old;
  });
});

describe("streak", () => {
  it("is 0 with no sessions", () => expect(streakAt([], "2026-09-10").streak).toBe(0));
  it("is 0 when a completed week missed", () => expect(streakAt(weekly(MON, [2]), week(1)).streak).toBe(0));
  it("is 1 for one hit week completed", () => expect(streakAt(weekly(MON, [3]), week(1)).streak).toBe(1));
  it("counts several consecutive hit weeks", () => expect(streakAt(weekly(MON, [3, 4, 3]), week(3)).streak).toBe(3));
  it("is broken by a missed week in the middle", () => expect(streakAt(weekly(MON, [3, 2, 3, 3]), week(4)).streak).toBe(2));
  it("never breaks on the week in progress", () => {
    const s = weekly(MON, [3, 3, 1]);
    expect(streakAt(s, addDays(week(2), 1)).streak).toBe(2); // Tuesday, 1 of 3
  });
  it("adds the current week once it hit", () => {
    expect(streakAt(weekly(MON, [3, 3, 3]), addDays(week(2), 2)).streak).toBe(3);
    expect(streakAt(weekly(MON, [0, 0, 3]), addDays(week(2), 2)).streak).toBe(1);
  });
  it("ignores sessions after today", () => {
    expect(streakAt(weekly(MON, [3, 3]), addDays(week(0), 6)).streak).toBe(1);
  });
});

describe("card line", () => {
  const prev = weekly(MON, [3, 3]); // two hit weeks, then week 2 in progress
  it("target met: safe", () => {
    const s = [...prev, ...weekly(week(2), [3])];
    expect(card(s, addDays(week(2), 2)).text).toBe("Streak safe this week.");
    expect(card(s, addDays(week(2), 6)).text).toBe("Streak safe this week."); // last day, already hit
  });
  it("needs sessions and reachable", () => {
    const s = [...prev, ...weekly(week(2), [1])];
    expect(card(s, addDays(week(2), 2)).text).toBe("1 of 3 this week. 5 days left, 2 to go.");
    expect(card(s, addDays(week(2), 4)).text).toBe("1 of 3 this week. 3 days left, 2 to go."); // exactly reachable
    expect(card(prev, week(2)).text).toBe("0 of 3 this week. 7 days left, 3 to go.");
  });
  it("last day of the week, one to go", () => {
    const s = [...prev, ...weekly(week(2), [2])];
    expect(card(s, addDays(week(2), 6)).text).toBe("2 of 3 this week. 1 day left, 1 to go.");
  });
  it("no longer reachable", () => {
    const s = [...prev, ...weekly(week(2), [1])];
    const text = "This week can't reach 3 now. Your streak resets Monday; the next one starts then.";
    expect(card(s, addDays(week(2), 6)).text).toBe(text); // 1 day left, 2 to go
  });
  it("no streak: start one", () => {
    const text = "Start a streak: 3 sessions in a week.";
    expect(card([], "2026-09-10").text).toBe(text);
    expect(card(weekly(MON, [2, 2]), addDays(week(1), 6)).text).toBe(text);
  });
});

describe("badges", () => {
  it("Ten and Fifty at exactly 10 and 50", () => {
    const nine = weekly(MON, [7, 2]);
    expect(badge(nine, week(5), "ten")).toMatchObject({ earned: false, current: 9, target: TEN_SESSIONS, text: "9 / 10 sessions" });
    const ten = weekly(MON, [7, 3]);
    expect(badge(ten, week(5), "ten")).toEqual({ id: "ten", name: "Ten sessions", earned: true, date: addDays(week(1), 2) });
    const many = weekly(MON, Array(8).fill(7)); // 56 sessions
    expect(badge(many, week(8), "fifty")).toMatchObject({ earned: true, date: addDays(week(7), 0) }); // the 50th is Monday of week 7
    expect(badge(weekly(MON, Array(7).fill(7)), week(8), "fifty")).toMatchObject({ earned: false, current: 49, target: FIFTY_SESSIONS });
  });
  it("Ten stays earned and keeps its date later", () => {
    const s = weekly(MON, [7, 3]);
    expect(badge(s, week(30), "ten")).toMatchObject({ earned: true, date: addDays(week(1), 2) });
  });
  it("only counts sessions up to today", () => {
    expect(badge(weekly(MON, [7, 3]), week(1), "ten")).toMatchObject({ earned: false, current: 8 });
  });

  it("Steady at exactly 7 of 8, date the last day of the window", () => {
    const s = weekly(MON, [3, 3, 3, 3, 3, 3, 3, 2]);
    expect(badge(s, week(8), "steady")).toEqual({ id: "steady", name: "Steady", earned: true, date: addDays(week(7), 6) });
  });
  it("Steady not at 6 of 8, with a fraction", () => {
    const s = weekly(MON, [3, 3, 3, 3, 3, 3, 2, 2]);
    expect(badge(s, week(8), "steady")).toMatchObject({ earned: false, current: 6, target: 7, text: "6 / 7 weeks" });
  });
  it("Steady needs completed weeks", () => {
    const s = weekly(MON, [3, 3, 3, 3, 3, 3, 3, 3]);
    expect(badge(s, addDays(week(7), 6), "steady")).toMatchObject({ earned: false, current: 7 }); // week 7 is not finished on its Sunday
    expect(badge(s, week(8), "steady")).toMatchObject({ earned: true, date: addDays(week(7), 6) });
  });
  it("Steady stays unlocked after the window moves past the qualifying weeks", () => {
    const s = weekly(MON, [3, 3, 3, 3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(badge(s, week(20), "steady")).toMatchObject({ earned: true, date: addDays(week(7), 6) });
    expect(streakAt(s, week(20)).streak).toBe(0);
  });

  it("Volume doubled on 005's owner fixture", () => {
    const b = badge(ownerFixture(), "2026-12-02", "volume-doubled");
    expect(b.earned).toBe(true);
    if (b.earned) expect(b.date <= "2026-11-29" && b.date >= "2026-09-27").toBe(true);
  });
  it("Volume doubled keeps its date once earned, and reports a ratio before", () => {
    const own = ownerFixture();
    const at = badge(own, "2026-12-02", "volume-doubled");
    expect(badge(own, "2027-06-01", "volume-doubled")).toEqual(at);
    const flat = weekly(MON, [3, 3, 3, 3]);
    expect(badge(flat, addDays(week(3), 6), "volume-doubled")).toMatchObject({ earned: false, current: 1, target: 2 });
  });

  it("First PR unlocks on the session that sets it", () => {
    const s = history(BENCH, [40, 40, 45, 50]); // sessions 5 to 8 Jan; the third is the first PR
    expect(badge(s, "2026-02-01", "first-pr")).toEqual({ id: "first-pr", name: "First PR", earned: true, date: "2026-01-07" });
    expect(badge(s, "2026-01-06", "first-pr")).toMatchObject({ earned: false, current: 0, target: 1 });
    expect(badge(history(BENCH, [40, 40, 40, 40]), "2026-02-01", "first-pr")).toMatchObject({ earned: false });
  });
});
