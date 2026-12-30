// The design tokens, dark and light. Pure, so a test can check contrast in Node.
export type Mode = "dark" | "light";
// One sky per part of the day: dawn is the morning, day the afternoon, dusk the evening. `sun` is the
// light's colour (the moon's at night), `at` where it sits (0 to 1 across and down), `glow` its opacity
// there; `stars` the opacity of the night's stars, 0 for none.
export interface Sky { stops: [string, string, string, string]; sun: string; at: [number, number]; glow: number; stars: number; far: string; near: string }
export type SkyKind = "dawn" | "day" | "dusk" | "night";

export interface Theme {
  mode: Mode;
  page: string;
  card: string; // may be rgba; `cardOn` is what it looks like on the page
  cardOn: string;
  line: string;
  text: string;
  body: string;
  muted: string;
  sleep: string;
  charge: string;
  stress: string;
  warm: string; // the low-day tint, and a flat lift on Progress
  // The status colours (src/today/status.ts); neutral is `muted`. Used for status only, never for a metric.
  good: string;
  watch: string;
  bad: string;
  chartSeries: string; // plain chart bars: no status, no metric
  error: string;
  // Actions that delete. Its own token: the health status `bad` is not an action colour.
  destructive: string;
  onDestructive: string;
  chip: string;
  buttonBg: string;
  buttonText: string;
  tabBar: string;
  track: string; // the empty part of a ring
  heroText: string;
  scrim: number; // how much of the page colour is laid over the sky, behind the words
  sky: Record<SkyKind, Sky>;
}

export const PALETTES: Record<Mode, Theme> = {
  dark: {
    mode: "dark", page: "#0b0e12", card: "rgba(255,255,255,0.05)", cardOn: "#171a1e", line: "rgba(255,255,255,0.07)",
    text: "#eef2f5", body: "#d6dde3", muted: "#98a3af", sleep: "#7c8cff", charge: "#2ee6a6", stress: "#ffb24d", warm: "#ffc978", good: "#2ee6a6", watch: "#ffb24d", bad: "#ff8f8f", chartSeries: "#5f9e8a",
    error: "#ff9d9d", destructive: "#ff8f8f", onDestructive: "#0b0e12", chip: "#1b2027", buttonBg: "#eef2f5", buttonText: "#0b0e12", tabBar: "#161a1f", track: "rgba(255,255,255,0.08)",
    heroText: "#eef2f5", scrim: 0.45,
    sky: {
      dawn: { stops: ["#0e1a2b", "#3a3553", "#c98a76", "#0b0e12"], sun: "#ffd6b0", at: [0.72, 0.78], glow: 0.5, stars: 0, far: "#1f2233", near: "#12141d" },
      day: { stops: ["#123a66", "#24598f", "#5d8cb6", "#0b0e12"], sun: "#f4f1e0", at: [0.76, 0.34], glow: 0.45, stars: 0, far: "#1c3450", near: "#101c2a" },
      dusk: { stops: ["#261b36", "#6a3a48", "#c7763f", "#0b0e12"], sun: "#ffc27a", at: [0.28, 0.76], glow: 0.55, stars: 0, far: "#33222c", near: "#181218" },
      night: { stops: ["#040716", "#0a1130", "#1c2a55", "#0b0e12"], sun: "#c9d6ff", at: [0.8, 0.26], glow: 0.3, stars: 0.6, far: "#111a33", near: "#0b101d" },
    },
  },
  light: {
    mode: "light", page: "#f3f4f6", card: "#ffffff", cardOn: "#ffffff", line: "rgba(16,24,32,0.08)",
    text: "#141a22", body: "#2a323d", muted: "#4a5565", sleep: "#4553c9", charge: "#0a7350", stress: "#8a5200", warm: "#8a5200", good: "#0a7350", watch: "#8a5200", bad: "#b3261e", chartSeries: "#77b5a1",
    error: "#9c1c1c", destructive: "#b3261e", onDestructive: "#ffffff", chip: "#ffffff", buttonBg: "#141a22", buttonText: "#f3f4f6", tabBar: "#ffffff", track: "rgba(16,24,32,0.08)",
    heroText: "#141a22", scrim: 0.2,
    sky: {
      dawn: { stops: ["#bcd2ee", "#dbe6f4", "#f8d3ac", "#f3f4f6"], sun: "#fff0d0", at: [0.72, 0.78], glow: 0.95, stars: 0, far: "#c3ccda", near: "#dde1e9" },
      day: { stops: ["#8fc3f2", "#bcdcf7", "#e2f1fb", "#f3f4f6"], sun: "#fff6c9", at: [0.76, 0.34], glow: 0.95, stars: 0, far: "#b4cbe2", near: "#d8e4ee" },
      dusk: { stops: ["#c9b8dc", "#eec3bd", "#f7c48c", "#f3f4f6"], sun: "#ffdfa8", at: [0.28, 0.76], glow: 0.85, stars: 0, far: "#c7b2bc", near: "#ded3d6" },
      night: { stops: ["#8495c2", "#a3b1d6", "#c6cee6", "#f3f4f6"], sun: "#ffffff", at: [0.8, 0.26], glow: 0.7, stars: 0.9, far: "#98a5c8", near: "#c3cadd" },
    },
  },
};

// A #rrggbb token at an opacity of 0 to 1, as #rrggbbaa.
export const withAlpha = (hex: string, alpha: number): string =>
  `${hex}${Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, "0")}`;
