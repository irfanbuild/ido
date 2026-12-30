// Top set weight of each session, placed by date across the range. A PR session is a ringed dot, and the
// selected session (from the table, or a tap here) is marked. No usual range: there is no baseline for a lift.
import { Pressable, View } from "react-native";
import Svg, { Circle, Line, Polyline, Text as SvgText } from "react-native-svg";
import { fmtKg, type LiftSession } from "../../strength/index.ts";
import { formatDay } from "../../today/index.ts";
import { SVG_FONT, useWidth } from "../progress/useWidth.ts";
import type { Theme } from "../tokens.ts";

const AXIS_W = 40, PAD = 10, PLOT_H = 150, TOP = 22, LABEL_H = 26, FONT = 15;

const day = (date: string): number => Date.parse(`${date}T00:00:00Z`);
export const shortDay = (date: string): string => formatDay(date).replace(/^\S+ /, "");

export const liftChartSummary = (sessions: LiftSession[]): string =>
  `Top set in kilograms per session: ${sessions.map((s) => `${s.date} ${fmtKg(s.weightKg)}${s.pr ? " (PR)" : ""}`).join(", ")}.`;

// Round gridlines around the weights, 3 to 6 of them.
export function weightTicks(min: number, max: number): number[] {
  const step = [2.5, 5, 10, 20, 25, 50, 100].find((s) => (max - min) / s <= 4) ?? 100;
  const low = Math.max(0, Math.floor((min - step) / step) * step);
  const high = Math.ceil((max + step / 2) / step) * step;
  return Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);
}

export function LiftChart({ theme, color, sessions, range, selected, select }: { theme: Theme; color: string; sessions: LiftSession[]; range: { from: string; to: string }; selected: number | null; select: (id: number) => void }) {
  const [width, onLayout] = useWidth();
  const weights = sessions.map((s) => s.weightKg);
  const ticks = weightTicks(Math.min(...weights), Math.max(...weights));
  const low = ticks[0]!, high = ticks[ticks.length - 1]!;
  const x = (date: string): number => AXIS_W + PAD + ((day(date) - day(range.from)) / (day(range.to) - day(range.from))) * (width - AXIS_W - 2 * PAD);
  const y = (kg: number): number => TOP + (1 - (kg - low) / (high - low)) * PLOT_H;
  const lastPr = [...sessions].reverse().find((s) => s.pr);
  const nearest = (at: number): void => {
    const hit = sessions.reduce((a, b) => (Math.abs(x(b.date) - at) < Math.abs(x(a.date) - at) ? b : a));
    select(hit.id);
  };
  return (
    <View onLayout={onLayout} style={{ overflow: "hidden" }}>
      <Pressable accessibilityRole="image" accessibilityLabel={liftChartSummary(sessions)} onPress={(e) => { nearest(e.nativeEvent.locationX); }}>
        <View pointerEvents="none">
          <Svg width={width} height={TOP + PLOT_H + LABEL_H}>
            {ticks.map((kg) => <Line key={`line-${kg}`} x1={AXIS_W} x2={width} y1={y(kg)} y2={y(kg)} stroke={theme.line} strokeWidth={1} />)}
            {ticks.map((kg) => <SvgText fontFamily={SVG_FONT} key={`tick-${kg}`} x={AXIS_W - 6} y={y(kg) + 5} fontSize={FONT} textAnchor="end" fill={theme.muted}>{fmtKg(kg)}</SvgText>)}
            <Polyline points={sessions.map((s) => `${x(s.date)},${y(s.weightKg)}`).join(" ")} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            {sessions.map((s) => (s.pr
              ? <Circle key={s.id} testID="chart-pr" cx={x(s.date)} cy={y(s.weightKg)} r={5} fill={theme.cardOn} stroke={color} strokeWidth={2.5} />
              : <Circle key={s.id} testID="chart-point" cx={x(s.date)} cy={y(s.weightKg)} r={3} fill={color} />))}
            {sessions.filter((s) => s.id === selected).map((s) => <Circle key={`sel-${s.id}`} testID="chart-selected" cx={x(s.date)} cy={y(s.weightKg)} r={9} fill="none" stroke={theme.text} strokeWidth={2} />)}
            {lastPr ? <SvgText fontFamily={SVG_FONT} x={Math.min(width - 12, x(lastPr.date))} y={y(lastPr.weightKg) - 11} fontSize={FONT} fontWeight="700" textAnchor="middle" fill={color}>PR</SvgText> : null}
            <SvgText fontFamily={SVG_FONT} x={AXIS_W} y={TOP + PLOT_H + 20} fontSize={FONT} textAnchor="start" fill={theme.muted}>{shortDay(range.from)}</SvgText>
            <SvgText fontFamily={SVG_FONT} x={width} y={TOP + PLOT_H + 20} fontSize={FONT} textAnchor="end" fill={theme.muted}>{shortDay(range.to)}</SvgText>
          </Svg>
        </View>
      </Pressable>
    </View>
  );
}
