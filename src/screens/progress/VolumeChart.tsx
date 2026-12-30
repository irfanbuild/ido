// Weekly volume as rounded bars on a tonnes axis. The text summary (src/strength/) is what a screen reader hears.
import { View } from "react-native";
import Svg, { Line, Rect, Text as SvgText } from "react-native-svg";
import { chartSummary, type Week } from "../../strength/index.ts";
import { formatDay } from "../../today/index.ts";
import type { Theme } from "../tokens.ts";
import { SVG_FONT, useWidth } from "./useWidth.ts";

const AXIS_W = 40, TOP = 8, PLOT_H = 120, LABEL_H = 26, FONT = 15;
const LABEL_ROOM = 62; // the least distance between two Monday labels
const NO_DATA_ROOM = 58;

// 2 or 3 round gridlines above zero, the top one at or over the tallest week.
export function axisTicks(maxTonnes: number): number[] {
  const max = maxTonnes > 0 ? maxTonnes : 1;
  const base = 10 ** (Math.floor(Math.log10(max)) - 1);
  const step = [1, 2, 2.5, 5, 10, 20, 25, 50].map((m) => m * base).find((s) => max / s <= 3)!;
  const count = Math.max(2, Math.ceil(max / step));
  const decimals = Math.max(0, 1 - Math.floor(Math.log10(step))); // enough for this step, so tiny weeks keep distinct ticks
  return [...new Set(Array.from({ length: count }, (_, i) => Number(((i + 1) * step).toFixed(decimals))))];
}

export function VolumeChart({ theme, weeks }: { theme: Theme; weeks: Week[] }) {
  const [width, onLayout] = useWidth();
  const ticks = axisTicks(Math.max(0, ...weeks.map((w) => w.volumeKg)) / 1000);
  const top = ticks[ticks.length - 1]!;
  const slot = (width - AXIS_W) / Math.max(1, weeks.length);
  const barW = Math.max(2, Math.min(72, slot * 0.72));
  const y = (tonnes: number): number => TOP + PLOT_H * (1 - tonnes / top);
  const lastFull = weeks.reduce((found, w, i) => (w.full && w.sessions > 0 ? i : found), -1);
  const every = Math.max(1, Math.ceil(LABEL_ROOM / slot));
  const left = (i: number): number => AXIS_W + i * slot + (slot - barW) / 2;
  return (
    <View onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={chartSummary(weeks)} style={{ overflow: "hidden" }}>
      <Svg width={width} height={TOP + PLOT_H + LABEL_H}>
        {[0, ...ticks].map((t) => (
          <Line key={`line-${t}`} x1={AXIS_W} x2={width} y1={y(t)} y2={y(t)} stroke={theme.line} strokeWidth={1} />
        ))}
        {[0, ...ticks].map((t) => (
          <SvgText fontFamily={SVG_FONT} key={`tick-${t}`} x={AXIS_W - 6} y={y(t) + 5} fontSize={FONT} textAnchor="end" fill={theme.muted}>{t === top ? `${t} t` : String(t)}</SvgText>
        ))}
        {weeks.map((w, i) => {
          if (w.sessions === 0) return slot >= NO_DATA_ROOM ? <SvgText fontFamily={SVG_FONT} key={w.start} x={AXIS_W + i * slot + slot / 2} y={TOP + PLOT_H - 16} fontSize={FONT} textAnchor="middle" fill={theme.muted}>No data</SvgText> : null;
          if (w.volumeKg <= 0) return null;
          const h = Math.max(2, TOP + PLOT_H - y(w.volumeKg / 1000));
          const r = Math.min(6, barW / 2, h / 2);
          return <Rect key={w.start} testID={!w.full ? "bar-part" : i === lastFull ? "bar-latest" : "bar-full"} x={left(i)} y={TOP + PLOT_H - h} width={barW} height={h} rx={r} ry={r}
            fill={theme.chartSeries} fillOpacity={!w.full ? 0.35 : i === lastFull ? 1 : 0.7} stroke={w.full ? "none" : theme.chartSeries} strokeWidth={w.full ? 0 : 1.5} />;
        })}
        {/* Hatching, so a part week reads without its colour. */}
        {weeks.map((w, i) => (w.full || w.volumeKg <= 0 ? null : [8, 16, 24].filter((d) => d < TOP + PLOT_H - y(w.volumeKg / 1000)).map((d) => (
          <Line key={`${w.start}-${d}`} x1={left(i) + 2} x2={left(i) + barW - 2} y1={y(w.volumeKg / 1000) + d} y2={y(w.volumeKg / 1000) + d} stroke={theme.chartSeries} strokeWidth={1} />
        ))))}
        {weeks.map((w, i) => {
          if ((weeks.length - 1 - i) % every !== 0) return null;
          const last = i === weeks.length - 1;
          return (
            <SvgText fontFamily={SVG_FONT} key={w.start} x={last ? width : AXIS_W + i * slot + slot / 2} y={TOP + PLOT_H + 20} fontSize={FONT} textAnchor={last ? "end" : "middle"} fill={theme.muted}>
              {formatDay(w.start).replace(/^\S+ /, "")}
            </SvgText>
          );
        })}
      </Svg>
    </View>
  );
}
