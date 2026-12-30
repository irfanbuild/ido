// The three demo days, run through the real rules: the verdicts the demo check expects, and the made-up
// HRV baseline reading 42 to 50.
import { evaluateToday } from "../../today/index.ts";
import { applyDemoDay, DEMO_DAY_NAMES, loadDemoCache } from "../data.ts";

const WIDE = { from: "0000-01-01", to: "9999-12-31" };
it.each([["Recovery low", "low", ["hrv", "restingHeartRate", "bodyBattery", "stress"]], ["Mostly steady", "steady", ["hrv"]], ["All clear", "clear", []]])("%s gives %s with %j off", async (name, kind, off) => {
  const cache = await loadDemoCache("2026-12-02", "x");
  await applyDemoDay(name as string, cache, "2026-12-02");
  const v = evaluateToday(await cache.getDailySummaries(WIDE), Date.parse("2026-12-02T12:00:00Z"))!;
  expect(v.verdict.kind).toBe(kind);
  expect(v.verdict.off).toEqual(off);
  const hrv = v.signals.find((s) => s.key === "hrv")!.band!;
  expect([Math.round(hrv.low), Math.round(hrv.high)]).toEqual([42, 50]);
});
it("names the three days", () => { expect(DEMO_DAY_NAMES).toEqual(["Recovery low", "Mostly steady", "All clear"]); });
