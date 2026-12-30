// The days of a period as a line with dots in each day's status colour, the usual of each day as a band
// behind it (steps: the average, dashed) and the picked day marked. Tap or drag picks a day, a tap on the
// picked one opens it; arrow keys and screen reader actions do the same. A day without data is a gap.
import { useMemo, useRef, useState } from "react";
import { PanResponder, Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { formatDay, indexAt, nearestWithData, stepWithData, type DayPoint } from "../../today/index.ts";
import { statusColor } from "../today/palette.ts";
import type { Theme } from "../tokens.ts";

export const CHART_HEIGHT = 160;
const PAD = 12; // room for the picked point at the edges
const SCRUB_START = 6; // sideways movement that makes a touch a drag

interface Props { theme: Theme; points: DayPoint[]; selected: number; label: string; spokenValue: string; onSelect: (date: string) => void; onOpen: (date: string) => void }

// The band as one shape per run of days that have one, half a column past the first and last of the run.
function bandPath(points: DayPoint[], cell: number, y: (v: number) => number): string {
  let path = "";
  let run: { x: number; low: number; high: number }[] = [];
  const close = (): void => {
    const first = run[0];
    const last = run.at(-1);
    if (!first || !last) return;
    const edge = [{ ...first, x: first.x - cell / 2 }, ...run, { ...last, x: last.x + cell / 2 }];
    path += edge.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${y(p.high).toFixed(1)} `).join("");
    path += [...edge].reverse().map((p) => `L${p.x.toFixed(1)} ${y(p.low).toFixed(1)} `).join("") + "Z ";
    run = [];
  };
  points.forEach((p, i) => { if (p.band) run.push({ x: (i + 0.5) * cell, ...p.band }); else close(); });
  close();
  return path;
}

export function Chart(props: Props) {
  const { theme, points, selected, label, spokenValue } = props;
  const window = useWindowDimensions().width - 54; // the card's margins, padding and border, until measured
  const [measured, setMeasured] = useState<number | null>(null); // narrower than the window beside Home
  const width = Math.max(200, measured ?? window);
  // Everything but the picked day, rebuilt only for other days or another size.
  const plot = useMemo(() => {
    const values = points.flatMap((p) => [...(p.value === null ? [] : [p.value]), ...(p.band ? [p.band.low, p.band.high] : []), ...(p.average === null ? [] : [p.average])]);
    const min = values.length ? Math.min(...values) : 0;
    const span = (values.length ? Math.max(...values) : 1) - min || 1;
    const cell = width / points.length;
    const x = (i: number): number => (i + 0.5) * cell;
    const y = (v: number): number => PAD + (1 - (v - min) / span) * (CHART_HEIGHT - 2 * PAD);
    let averages = "";
    let gap = true;
    points.forEach((p, i) => {
      if (p.average === null) { gap = true; return; }
      averages += `${gap ? "M" : "L"}${x(i).toFixed(1)} ${y(p.average).toFixed(1)} `;
      gap = false;
    });
    const band = bandPath(points, cell, y);
    const radius = points.length <= 7 ? 4 : points.length <= 28 ? 3 : 1.8;
    const behind = (
      <>
        {band === "" ? null : <Path testID="usual-band" d={band} fill={theme.muted} opacity={0.16} />}
        {averages === "" ? null : <Path testID="average-line" d={averages} fill="none" stroke={theme.muted} strokeWidth={1} strokeDasharray="4 5" />}
      </>
    );
    // Segments take the colour of the day they arrive at.
    const line = (
      <>
        {points.map((p, i) => {
          const before = points[i - 1];
          return p.value === null || before?.value == null ? null
            : <Path key={p.date} d={`M${x(i - 1).toFixed(1)} ${y(before.value).toFixed(1)} L${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`} fill="none" stroke={statusColor(p.level, theme)} strokeWidth={2} strokeLinecap="round" />;
        })}
        {points.map((p, i) => (p.value === null ? null : <Circle key={p.date} cx={x(i)} cy={y(p.value)} r={radius} fill={statusColor(p.level, theme)} />))}
      </>
    );
    return { x, y, behind, line };
  }, [points, width, theme]);
  const { x, y } = plot;
  const at = points[selected];

  const now = useRef({ ...props, width });
  now.current = { ...props, width };
  const dayValues = (): (number | null)[] => now.current.points.map((p) => p.value);
  const pick = (i: number): void => { const p = now.current.points[i]; if (p && i !== now.current.selected) now.current.onSelect(p.date); };
  const open = (): void => { const p = now.current.points[now.current.selected]; if (p) now.current.onOpen(p.date); };
  const move = (step: 1 | -1): void => { pick(stepWithData(dayValues(), now.current.selected, step)); };
  const touch = useRef({ x: 0, dragging: false });
  const [responder] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    // A vertical drag still scrolls the screen; a sideways one stays here, away from the period swipe.
    onPanResponderTerminationRequest: () => !touch.current.dragging,
    onShouldBlockNativeResponder: () => false,
    onPanResponderGrant: (e) => { touch.current = { x: e.nativeEvent.locationX, dragging: false }; },
    onPanResponderMove: (_, g) => {
      if (!touch.current.dragging && Math.abs(g.dx) > SCRUB_START && Math.abs(g.dx) > Math.abs(g.dy)) touch.current.dragging = true;
      if (touch.current.dragging) pick(nearestWithData(dayValues(), indexAt(touch.current.x + g.dx, now.current.width, now.current.points.length)));
    },
    onPanResponderRelease: (_, g) => {
      if (touch.current.dragging || Math.abs(g.dx) > SCRUB_START * 2 || Math.abs(g.dy) > SCRUB_START * 2) return;
      const at = nearestWithData(dayValues(), indexAt(touch.current.x, now.current.width, now.current.points.length));
      if (at === now.current.selected) open(); else pick(at);
    },
  }));
  const keys: object = Platform.OS !== "web" ? {} : {
    onKeyDown: (e: { key: string; preventDefault(): void }) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Enter") return;
      e.preventDefault();
      if (e.key === "Enter") open(); else move(e.key === "ArrowLeft" ? -1 : 1);
    },
  };

  // A weekday under each point for a week; four dates spread over longer ones.
  const ticks = points.length <= 7 ? points.map((p) => formatDay(p.date).slice(0, 3))
    : Array.from({ length: 4 }, (_, i) => formatDay(points[Math.floor((i * points.length) / 4)]!.date).slice(4));
  return (
    <View>
      <View testID="chart" {...responder.panHandlers} {...keys} tabIndex={0}
        accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: spokenValue }}
        accessibilityHint="Swipe up or down to change the day. Double tap to open it."
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }, { name: "activate" }]}
        onAccessibilityAction={(e) => { const a = e.nativeEvent.actionName; if (a === "activate") open(); else move(a === "increment" ? 1 : -1); }}
        onAccessibilityTap={open}
        onLayout={(e) => { setMeasured(e.nativeEvent.layout.width); }}>
        {/* Touches go to the view itself, so their position is measured from its left edge. */}
        <View style={s.plot}>
          <Svg width={width} height={CHART_HEIGHT}>
            {plot.behind}
            {at?.value == null ? null : <Line x1={x(selected)} x2={x(selected)} y1={0} y2={CHART_HEIGHT} stroke={theme.muted} strokeWidth={1} />}
            {plot.line}
            {at?.value == null ? null : (
              <>
                <Circle cx={x(selected)} cy={y(at.value)} r={11} fill={statusColor(at.level, theme)} opacity={0.25} />
                <Circle testID="selected-point" cx={x(selected)} cy={y(at.value)} r={6} fill={statusColor(at.level, theme)} stroke={theme.text} strokeWidth={2} />
              </>
            )}
          </Svg>
        </View>
      </View>
      <View style={[s.ticks, { width }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {ticks.map((t, i) => <Text key={i} style={[s.tick, points.length <= 7 && s.centred, { color: theme.muted }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{t}</Text>)}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  plot: { pointerEvents: "none" },
  ticks: { flexDirection: "row" },
  tick: { flex: 1, fontSize: 15, marginTop: 4 },
  centred: { textAlign: "center" },
});
