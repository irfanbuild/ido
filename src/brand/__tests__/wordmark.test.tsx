// The wordmark renders in both variants, and its paths stay those of the SVG masters.
import { render, screen } from "@testing-library/react-native";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BRAND_GREEN, BRAND_INK, Wordmark } from "../Wordmark.tsx";

const master = (name: string) => readFileSync(join(__dirname, "../../../assets/brand", name), "utf8");

// Every path element the component hands to react-native-svg, in drawing order.
function paths(node: unknown, found: { d: string; fill: unknown }[] = []) {
  if (node && typeof node === "object") {
    const { props, children } = node as { props: { d?: string; fill?: unknown }; children: unknown[] | null };
    if (props.d) found.push({ d: props.d, fill: props.fill });
    for (const child of children ?? []) paths(child, found);
  }
  return found;
}

test("is one header labelled iDo when asked, 26 high unless told otherwise", async () => {
  await render(<Wordmark header />);
  expect(screen.getByRole("header", { name: "iDo" })).toBeTruthy();
  expect(JSON.stringify(screen.toJSON())).toContain('"height":26');
});

test.each([
  ["onLight", "ido-wordmark-dark-on-white-transparent.svg", BRAND_INK],
  ["onDark", "ido-wordmark-white-on-dark-transparent.svg", "#FFFFFF"],
] as const)("%s draws the master's three paths", async (variant, file, ink) => {
  await render(<Wordmark variant={variant} height={30} />);
  const drawn = paths(screen.toJSON());
  expect(drawn).toHaveLength(3);
  for (const { d } of drawn) expect(master(file)).toContain(` d="${d}"`);
  // react-native-svg hands a colour over as an opaque ARGB number.
  const argb = (hex: string) => (0xff000000 | parseInt(hex.slice(1), 16)) >>> 0;
  expect(drawn.map((p) => (p.fill as { payload: number }).payload)).toEqual([ink, BRAND_GREEN, ink].map(argb));
});
