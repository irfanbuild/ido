// One plain arc over a visible track, exactly as long as the fraction (butt caps add nothing), and the
// percent in the middle. `size` scales the row's ring for the badge screen.
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import type { Theme } from "../tokens.ts";
import { RING_R, RING_SIZE, RING_WIDTH, ringArc } from "./ring.ts";

export function BadgeRing({ theme, part, size = RING_SIZE }: { theme: Theme; part: number; size?: number }) {
  const { arc, circumference, percent } = ringArc(part);
  const c = RING_SIZE / 2;
  return (
    <View style={[s.ring, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}>
        <Circle cx={c} cy={c} r={RING_R} fill="none" stroke={theme.muted} strokeOpacity={0.25} strokeWidth={RING_WIDTH} />
        {arc > 0 ? <Circle testID="ring-arc" cx={c} cy={c} r={RING_R} fill="none" stroke={theme.good} strokeWidth={RING_WIDTH} strokeLinecap="butt" strokeDasharray={[arc, circumference]} transform={`rotate(-90 ${c} ${c})`} /> : null}
      </Svg>
      <Text style={[s.percent, { color: theme.text, fontSize: Math.round(size * 0.26) }]} maxFontSizeMultiplier={1.2}>{`${percent}%`}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  ring: { alignItems: "center", justifyContent: "center" },
  percent: { position: "absolute", fontWeight: "700" },
});
