// The three rings: stroke 7, round caps, a soft glow under the arc. A ring with no value is dashed.
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import type { Ring, RingKey } from "../../today/index.ts";
import type { Theme } from "../tokens.ts";
import { OPEN_HINT } from "./cards.tsx";
import { statusColor } from "./palette.ts";
import { paneOpener } from "./usePane.ts";

const R = 36;
const ROUND = 2 * Math.PI * R;

function RingView({ ring, theme, size, onPress }: { ring: Ring; theme: Theme; size: number; onPress: () => void }) {
  const color = statusColor(ring.level, theme);
  const arc = ring.value === null ? 0 : (Math.min(100, Math.max(0, ring.value)) / 100) * ROUND;
  const stroke = (width: number, opacity: number) => (
    <Circle cx="44" cy="44" r={R} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeDasharray={`${arc} ${ROUND}`} opacity={opacity} transform="rotate(-90 44 44)" />
  );
  return (
    <Pressable style={s.ring} accessibilityRole="button" nativeID={paneOpener(`ring-${ring.key}`)} accessibilityLabel={ring.spoken} accessibilityHint={OPEN_HINT} onPress={onPress}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size} viewBox="0 0 88 88">
          <Circle cx="44" cy="44" r={R} fill={theme.page} fillOpacity={0.7} stroke={ring.value === null ? theme.muted : theme.track} strokeWidth={ring.value === null ? 3 : 7} strokeDasharray={ring.value === null ? "4 7" : undefined} />
          {arc > 0 ? <>{stroke(13, 0.12)}{stroke(10, 0.18)}{stroke(7, 1)}</> : null}
        </Svg>
        <View style={s.centre}><Text style={[s.value, { color: theme.text }]} maxFontSizeMultiplier={1.4}>{ring.value === null ? "" : String(Math.round(ring.value))}</Text></View>
      </View>
      <Text style={[s.name, { color: theme.text }]}>{ring.name}</Text>
      <Text style={[s.line, { color }]}>{ring.line}</Text>
    </Pressable>
  );
}

export function Rings({ rings, theme, open }: { rings: Ring[]; theme: Theme; open: (key: RingKey, from?: string) => void }) {
  const { fontScale } = useWindowDimensions();
  const size = 88 * Math.min(1.25, Math.max(1, fontScale));
  return <View style={s.row}>{rings.map((r) => <RingView key={r.key} ring={r} theme={theme} size={size} onPress={() => { open(r.key, `ring-${r.key}`); }} />)}</View>;
}

const s = StyleSheet.create({
  row: { flexDirection: "row", paddingHorizontal: 10, gap: 4, marginTop: -18 },
  ring: { flex: 1, alignItems: "center" },
  centre: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  value: { fontSize: 22, fontWeight: "700", letterSpacing: -0.6 },
  name: { fontSize: 15, fontWeight: "600", marginTop: 4, textAlign: "center" },
  line: { fontSize: 15, fontWeight: "600", marginTop: 1, textAlign: "center" },
});
