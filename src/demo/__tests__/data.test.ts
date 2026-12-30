import { loadDemoCache, DEMO_DAYS } from "../data.ts";

const WIDE = { from: "0000-01-01", to: "9999-12-31" };
describe("demo data", () => {
  it("holds 90 consecutive days of summaries and Monday, Wednesday, Friday strength sessions with sets", async () => {
    const cache = await loadDemoCache("2026-12-02", "2026-12-02T12:00:00.000Z");
    const days = await cache.getDailySummaries(WIDE);
    expect(days).toHaveLength(DEMO_DAYS);
    expect(days[0]!.date).toBe("2026-09-04");
    expect(days.at(-1)!.date).toBe("2026-12-02");
    const sessions = await cache.getStrengthSessions(WIDE);
    expect(sessions).toHaveLength(36); // three Fridays missed, so the streak and Steady are not trivial
    for (const s of sessions) {
      expect([1, 3, 5]).toContain(new Date(`${s.activity.startLocal!.slice(0, 10)}T00:00:00Z`).getUTCDay());
      expect(s.sets.some((x) => x.setType === "ACTIVE" && x.reps !== null && x.weightKg !== null)).toBe(true);
    }
    expect((await cache.getLastSync()).lastSyncedDate).toBe("2026-12-02");
  });
  it("is the same every time", async () => {
    const a = await (await loadDemoCache("2026-12-02", "x")).getDailySummaries(WIDE);
    const b = await (await loadDemoCache("2026-12-02", "x")).getDailySummaries(WIDE);
    expect(a).toEqual(b);
  });
});
