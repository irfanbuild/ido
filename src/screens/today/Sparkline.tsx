// The last 7 days as a line with dots, the usual range as a faint band behind it, so today's point reads
// inside or outside at a glance. The last point is today's (the tile's day). A missing day is a gap.
import { useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import type { Spark } from "../../today/index.ts";
import type { Theme } from "../tokens.ts";

const HEIGHT = 44;
const PAD = 7; // room for today's point at the edges
const FIRST_WIDTH = 140; // until the tile is measured

export function Sparkline({ theme, color, spark }: { theme: Theme; color: string; spark: Spark }) {
  const [width, setWidth] = useState(FIRST_WIDTH);
  const { points, band } = spark;
  const values = [...points.flatMap((p) => (p.value === null ? [] : [p.value])), ...(band ? [band.low, band.high] : [])];
  if (values.length === 0) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  const x = (i: number): number => PAD + (i * (width - 2 * PAD)) / Math.max(1, points.length - 1);
  const y = (v: number): number => (span === 0 ? HEIGHT / 2 : PAD + (1 - (v - min) / span) * (HEIGHT - 2 * PAD));
  let path = "";
  let gap = true;
  points.forEach((p, i) => {
    if (p.value === null) { gap = true; return; }
    path += `${gap ? "M" : "L"}${x(i).toFixed(1)} ${y(p.value).toFixed(1)} `;
    gap = false;
  });
  const lastIndex = points.length - 1;
  const last = points[lastIndex]?.value ?? null;
  return (
    <View style={{ height: HEIGHT, overflow: "hidden" }} onLayout={(e) => { setWidth(e.nativeEvent.layout.width); }}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={HEIGHT}>
        {band ? <Rect testID="spark-band" x={0} y={y(band.high)} width={width} height={Math.max(2, y(band.low) - y(band.high))} rx={3} fill={theme.muted} opacity={0.16} /> : null}
        {path === "" ? null : <Path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
        {points.map((p, i) => (p.value === null || i === lastIndex ? null : <Circle key={p.date} testID="spark-point" cx={x(i)} cy={y(p.value)} r={2.2} fill={color} />))}
        {last === null ? null : <Circle testID="spark-today" cx={x(lastIndex)} cy={y(last)} r={4.8} fill={color} stroke={theme.text} strokeWidth={1.5} />}
      </Svg>
    </View>
  );
}
