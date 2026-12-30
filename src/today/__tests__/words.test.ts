// The short words of the detail header: line 2 (the gap against the usual) and line 3 (the range, or the average).
import { rangeLineText, shortVerdictText, stepsShortText, verdictText } from "../words.ts";

const sleepBand = { low: 396, high: 474 }; // 6h 36m to 7h 54m

describe("the detail header's short verdict", () => {
  it.each([
    ["sleep", 26, "good", "26 min above your usual"],
    ["sleep", -95, "bad", "1h\u00a035m well below your usual"],
    ["sleep", -40, "watch", "40 min below your usual"],
    ["sleep", 0, "good", "Within your usual"],
    ["hrv", -6, "bad", "6 ms well below your usual"],
    ["hrv", -2, "watch", "2 ms below your usual"],
    ["restingHeartRate", 5, "bad", "5 bpm well above your usual"],
    ["restingHeartRate", 3, "watch", "3 bpm above your usual"],
    ["bodyBattery", -32, "bad", "32 well below your usual"],
    ["stress", 5, "watch", "5 above your usual"],
    ["hrv", 0, "good", "Within your usual"],
  ] as const)("%s %s %s: %s", (key, delta, level, text) => {
    expect(shortVerdictText(key, delta, level)).toBe(text);
  });
  it("keeps the gap and the direction of the long verdict", () => {
    for (const [delta, level] of [[26, "good"], [-95, "bad"], [0, "good"]] as const) {
      const long = verdictText("sleep", delta, level, sleepBand);
      expect(long.startsWith(shortVerdictText("sleep", delta, level).replace(/ your usual$/, ""))).toBe(true);
    }
  });
});

describe("the range line", () => {
  it("says the usual range in the unit of the signal, with an en dash", () => {
    expect(rangeLineText("sleep", sleepBand)).toBe("Usual range 6h\u00a036m–7h\u00a054m");
    expect(rangeLineText("hrv", { low: 42, high: 50 })).toBe("Usual range 42–50");
    expect(rangeLineText("bodyBattery", { low: 1000, high: 1200 })).toBe("Usual range 1,000–1,200");
    expect(rangeLineText("hrv", { low: 42, high: 50 })).not.toMatch(/[-—]/);
  });
});

describe("steps, which have an average and no range", () => {
  it("says the gap to the average and the average on its own line", () => {
    expect(stepsShortText(1920, 8200)).toEqual({ verdict: "6,280 below your average", range: "14-day average 8,200" });
    expect(stepsShortText(9000, 8200)).toEqual({ verdict: "800 above your average", range: "14-day average 8,200" });
    expect(stepsShortText(8200, 8200)).toEqual({ verdict: "Right on your average", range: "14-day average 8,200" });
  });
});
