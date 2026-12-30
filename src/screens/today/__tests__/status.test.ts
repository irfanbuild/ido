// Every status colour is readable as text on the tile and on the page, in both themes.
import { PALETTES } from "../../tokens.ts";
import { contrast, statusColor } from "../palette.ts";

const LEVELS = ["good", "watch", "bad", "neutral"] as const;

it.each(["light", "dark"] as const)("%s: each status colour passes WCAG AA (4.5 to 1) on the card and the page", (mode) => {
  const t = PALETTES[mode];
  for (const level of LEVELS) for (const bg of [t.cardOn, t.page]) expect({ level, bg, ok: contrast(statusColor(level, t), bg) >= 4.5 }).toEqual({ level, bg, ok: true });
});

it("gives the four levels four colours", () => {
  for (const t of Object.values(PALETTES)) expect(new Set(LEVELS.map((l) => statusColor(l, t))).size).toBe(4);
});
