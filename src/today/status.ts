// The one status scheme: how a value sits against the user's usual range. Rings, tiles, sparklines and the
// signal detail all colour by this, never by which metric it is. Pure; rule in docs/today.md.
import { SIGNALS, type SignalResult } from "./rules.ts";

// good: inside the usual, or beyond it in the good direction. watch: a little off. bad: well off.
// neutral: no value, no usual yet, or a number iDo does not score.
export type Level = "good" | "watch" | "bad" | "neutral";

// Beyond the band edge in the bad direction by no more than one half-width of the band is a little off;
// further is well off. A value on an edge is in.
export function levelFor(value: number | null, band: { low: number; high: number } | null, bad: "low" | "high"): Level {
  if (value === null || band === null) return "neutral";
  const beyond = bad === "low" ? band.low - value : value - band.high;
  if (beyond <= 0) return "good";
  return beyond <= (band.high - band.low) / 2 + 1e-9 ? "watch" : "bad";
}

export const levelOf = (r: SignalResult): Level => levelFor(r.value, r.band, SIGNALS.find((d) => d.key === r.key)!.bad);
