// Which text colour sits on which background on Today, for both palettes, so a test can check every pair
// against the 4.5 to 1 contrast the ticket asks for.
import type { Level } from "../../today/status.ts";
import { PALETTES, type Mode, type SkyKind, type Theme } from "../tokens.ts";

// The one colour for a status, everywhere. Colour follows status, never the metric.
export const statusColor = (level: Level, t: Theme): string => (level === "neutral" ? t.muted : t[level]);

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
// `over` laid on `under` with the given opacity.
export function mix(over: string, under: string, opacity: number): string {
  const u = rgb(under);
  return "#" + rgb(over).map((c, i) => Math.round(c * opacity + u[i]! * (1 - opacity)).toString(16).padStart(2, "0")).join("");
}

export function textOn(mode: Mode): [string, string, string][] {
  const t = PALETTES[mode];
  const out: [string, string, string][] = [
    ["text on page", t.text, t.page], ["muted on page", t.muted, t.page], ["error on page", t.error, t.page],
    ["text on card", t.text, t.cardOn], ["body on card", t.body, t.cardOn], ["muted on card", t.muted, t.cardOn],
    ["sleep on page", t.sleep, t.page], ["charge on page", t.charge, t.page], ["stress on page", t.stress, t.page],
    ["sleep on card", t.sleep, t.cardOn], ["charge on card", t.charge, t.cardOn], ["stress on card", t.stress, t.cardOn],
    ["good on card", t.good, t.cardOn], ["watch on card", t.watch, t.cardOn], ["bad on card", t.bad, t.cardOn],
    ["good on page", t.good, t.page], ["watch on page", t.watch, t.page], ["bad on page", t.bad, t.page],
    ["text on chip", t.text, t.chip], ["muted on tab bar", t.muted, t.tabBar], ["charge on tab bar", t.charge, t.tabBar],
    ["button", t.buttonText, t.buttonBg],
  ];
  // The hero words sit on the sky under a wash of the page colour, and may cross the light's glow and the stars.
  for (const kind of Object.keys(t.sky) as SkyKind[]) {
    const { stops, sun, glow, stars } = t.sky[kind];
    stops.forEach((stop, i) => {
      out.push([`hero words on ${kind} stop ${i}`, t.heroText, mix(t.page, stop, t.scrim)]);
      out.push([`hero words on ${kind} sun over stop ${i}`, t.heroText, mix(t.page, mix(sun, stop, glow), t.scrim)]);
      if (stars > 0) out.push([`hero words on ${kind} star over stop ${i}`, t.heroText, mix(t.page, mix(sun, stop, stars), t.scrim)]);
    });
  }
  return out;
}

// WCAG 2.x contrast ratio of two #rrggbb colours.
export function contrast(a: string, b: string): number {
  const lum = (hex: string): number => {
    const [r, g, bl] = rgb(hex).map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
