import { PALETTES, withAlpha } from "../../tokens.ts";

it("adds an alpha channel to a hex token", () => {
  expect(withAlpha("#2ee6a6", 0.12)).toBe("#2ee6a61f");
  expect(withAlpha("#000000", 0)).toBe("#00000000");
  expect(withAlpha("#ffffff", 2)).toBe("#ffffffff");
  for (const t of Object.values(PALETTES)) for (const c of [t.charge, t.warm]) expect(withAlpha(c, 0.12)).toMatch(/^#[0-9a-f]{8}$/);
});
