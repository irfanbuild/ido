import { contrast, mix, textOn } from "../palette.ts";

it.each(["dark", "light"] as const)("%s: every text colour on its background is at least 4.5 to 1 (WCAG contrast formula)", (mode) => {
  for (const [name, fg, bg] of textOn(mode)) expect({ name, ok: contrast(fg, bg) >= 4.5 }).toEqual({ name, ok: true });
});

it("computes contrast and mixes colours", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(mix("#ffffff", "#000000", 0.5)).toBe("#808080");
});
