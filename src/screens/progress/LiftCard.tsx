// One lift: first to latest top set, the trend over that same range and every session's best as a small line.
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Polyline } from "react-native-svg";
import { fmtKg, type Lift } from "../../strength/index.ts";
import { Icon } from "../icons.tsx";
import { statusColor } from "../today/palette.ts";
import type { Theme } from "../tokens.ts";
import { paneOpener } from "../today/usePane.ts";

export const LIFT_HINT = "Shows the lift";

// The trend in words, from the two numbers on the card.
export function trendText({ status, changePercent }: Pick<Lift, "status" | "changePercent">): string {
  switch (status.kind) {
    case "pr": return `PR · +${changePercent}%`;
    case "up": return `Up ${changePercent}%`;
    case "down": return `Down ${-changePercent}%`;
    case "steady": return "Steady · 0%";
    case "none": return "Not enough data";
  }
}

// A trend is not a health verdict: toward the goal reads good, the rest neutral.
export const trendColor = (theme: Theme, status: Lift["status"]): string => statusColor(status.kind === "up" || status.kind === "pr" ? "good" : "neutral", theme);

const SPARK_W = 112, SPARK_H = 44, PAD = 4;
function Sparkline({ theme, values, color }: { theme: Theme; values: number[]; color: string }) {
  const min = Math.min(...values), span = Math.max(...values) - min;
  const points = values.map((v, i) => ({
    x: PAD + (i / Math.max(1, values.length - 1)) * (SPARK_W - 2 * PAD),
    y: span === 0 ? SPARK_H / 2 : PAD + (1 - (v - min) / span) * (SPARK_H - 2 * PAD - 3),
  }));
  const end = points[points.length - 1]!;
  return (
    <Svg width={SPARK_W} height={SPARK_H}>
      <Line x1={PAD} x2={SPARK_W - PAD} y1={SPARK_H - 1} y2={SPARK_H - 1} stroke={theme.line} strokeWidth={1} />
      <Polyline points={points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={end.x} cy={end.y} r={3.5} fill={color} />
    </Svg>
  );
}

export function LiftCard({ theme, lift, selected = false, onPress }: { theme: Theme; lift: Lift; selected?: boolean; onPress: () => void }) {
  const trend = trendText(lift);
  const color = trendColor(theme, lift.status);
  const one = lift.status.kind === "none"; // one session: a weight, not a change
  const value = one ? `${fmtKg(lift.latest)} kg` : `${fmtKg(lift.first)} → ${fmtKg(lift.latest)} kg`;
  return (
    <Pressable accessibilityRole="button" nativeID={paneOpener(lift.key)} accessibilityLabel={`${lift.name}, ${one ? "" : `${fmtKg(lift.first)} to `}${fmtKg(lift.latest)} kilograms, ${trend}`} accessibilityHint={LIFT_HINT} accessibilityState={{ selected }} onPress={onPress}
      style={[s.card, { backgroundColor: theme.card, borderColor: selected ? theme.good : theme.line }]}>
      <View style={s.grow}>
        <Text style={[s.name, { color: theme.text }]}>{lift.name}</Text>
        <Text style={[s.value, { color: theme.text }]}>{value}</Text>
        <Text style={[s.trend, { color }]}>{trend}</Text>
      </View>
      <Sparkline theme={theme} values={lift.best} color={color} />
      <View style={s.chevron}><Icon name="chevron" color={theme.muted} size={16} /></View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 94, borderWidth: 1, borderRadius: 18, paddingVertical: 10, paddingLeft: 16, paddingRight: 8 },
  grow: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: "700" },
  value: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
  trend: { fontSize: 15, fontWeight: "700" },
  chevron: { transform: [{ rotate: "-90deg" }] },
});
