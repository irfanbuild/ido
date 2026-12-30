// The welcome drawings: rings over a sky, a week against your usual, and a phone that talks to Garmin
// with nothing in between. Shapes only, no numbers, in the theme's colours.
import { View } from "react-native";
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import type { Theme } from "../tokens.ts";

export type Drawing = "meaning" | "usual" | "private";

function Sky({ theme }: { theme: Theme }) {
  const sky = theme.sky.dawn;
  return (
    <>
      <Defs>
        <LinearGradient id="welcomeSky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={sky.stops[0]} />
          <Stop offset="0.55" stopColor={sky.stops[1]} />
          <Stop offset="0.82" stopColor={sky.stops[2]} />
          <Stop offset="1" stopColor={sky.stops[3]} />
        </LinearGradient>
      </Defs>
      <Rect width="320" height="240" rx="24" fill="url(#welcomeSky)" />
      <Circle cx="232" cy="176" r="26" fill={sky.sun} opacity={sky.glow} />
      <Path d="M0 196 L56 160 L98 180 L148 138 L196 176 L232 156 L276 182 L320 162 L320 216 Q320 240 296 240 L24 240 Q0 240 0 216Z" fill={sky.far} />
      <Path d="M0 218 L64 192 L120 208 L176 182 L224 206 L276 190 L320 208 L320 216 Q320 240 296 240 L24 240 Q0 240 0 216Z" fill={sky.near} />
    </>
  );
}

function ring(cx: number, cy: number, r: number, part: number, color: string, theme: Theme) {
  const round = 2 * Math.PI * r;
  return (
    <G>
      <Circle cx={cx} cy={cy} r={r} fill={theme.page} fillOpacity={0.75} stroke={theme.track} strokeWidth={9} />
      <Circle cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth={9} strokeLinecap="round" strokeDasharray={`${part * round} ${round}`} transform={`rotate(-90 ${cx} ${cy})`} />
    </G>
  );
}

function Panel({ theme }: { theme: Theme }) {
  return <Rect x="28" y="34" width="264" height="150" rx="18" fill={theme.page} opacity={0.86} />;
}

export function Illustration({ kind, theme }: { kind: Drawing; theme: Theme }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: "100%", maxWidth: 360, aspectRatio: 4 / 3, alignSelf: "center" }}>
      <Svg width="100%" height="100%" viewBox="0 0 320 240">
        <Sky theme={theme} />
        {kind === "meaning" ? (
          <>
            {ring(72, 112, 34, 0.8, theme.sleep, theme)}
            {ring(160, 92, 42, 0.92, theme.charge, theme)}
            {ring(248, 112, 34, 0.36, theme.stress, theme)}
          </>
        ) : null}
        {kind === "usual" ? (
          <>
            <Panel theme={theme} />
            <Rect x="44" y="92" width="232" height="40" rx="8" fill={theme.sleep} opacity={0.2} />
            <Path d="M56 116 L88 104 L120 120 L152 100 L184 114 L216 106 L264 68" fill="none" stroke={theme.sleep} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
            {[[56, 116], [88, 104], [120, 120], [152, 100], [184, 114], [216, 106]].map(([x, y]) => <Circle key={x} cx={x} cy={y} r={4} fill={theme.sleep} />)}
            <Circle cx="264" cy="68" r="6" fill={theme.charge} />
            <Circle cx="264" cy="68" r="12" fill="none" stroke={theme.charge} strokeWidth={2} />
          </>
        ) : null}
        {kind === "private" ? (
          <>
            <Panel theme={theme} />
            <Rect x="62" y="58" width="58" height="102" rx="12" fill="none" stroke={theme.text} strokeWidth={3} />
            <Rect x="79" y="106" width="24" height="20" rx="4" fill={theme.charge} />
            <Path d="M84 106 V100 Q91 90 98 100 V106" fill="none" stroke={theme.charge} strokeWidth={3} />
            <Line x1="132" y1="109" x2="200" y2="109" stroke={theme.charge} strokeWidth={3} strokeLinecap="round" strokeDasharray="2 10" />
            <Rect x="224" y="62" width="26" height="24" rx="6" fill={theme.muted} opacity={0.5} />
            <Rect x="224" y="132" width="26" height="24" rx="6" fill={theme.muted} opacity={0.5} />
            <Circle cx="237" cy="109" r="28" fill="none" stroke={theme.text} strokeWidth={3} />
            <Path d="M225 110 H231 L235 100 L241 118 L245 110 H250" fill="none" stroke={theme.sleep} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : null}
      </Svg>
    </View>
  );
}
