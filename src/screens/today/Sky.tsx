// The hero's sky: one scene per part of the day by the phone's clock (dayPart in src/today/hero.ts), with
// the same mountains under each: soft dawn, clear afternoon, warm evening, deep blue night with stars.
// The verdict does not change it. Drawn with react-native-svg; it fills whatever height the words need.
import { Platform, StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import type { DayPart } from "../../today/index.ts";
import type { SkyKind, Theme } from "../tokens.ts";

// A wide browser window crops the scene heavily: keep its bottom, where it fades into the page.
const ANCHOR = Platform.OS === "web" ? "xMidYMax slice" : "xMidYMid slice";

export const SKY_OF: Record<DayPart, SkyKind> = { morning: "dawn", afternoon: "day", evening: "dusk", night: "night" };
// x, y and radius of each star, in the drawing's 360 by 250. Fixed, so a redraw does not move them.
const STARS: [number, number, number][] = [[24, 34, 1], [52, 92, 0.8], [88, 18, 1.2], [126, 58, 0.7], [158, 26, 0.9], [196, 84, 0.8], [214, 14, 1.1], [246, 50, 0.7], [268, 102, 1], [318, 20, 0.8], [336, 88, 1.2], [344, 132, 0.7], [18, 134, 0.9], [176, 122, 0.7]];

export function Sky({ part, theme }: { part: DayPart; theme: Theme }) {
  const sky = theme.sky[SKY_OF[part]];
  return (
    // The wrapping View spans the hero edge to edge; an Svg sized in percent would stop at its padding.
    <View testID={`sky-${part}`} style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 360 250" preserveAspectRatio={ANCHOR}>
        <Defs>
          <LinearGradient id="sk" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={sky.stops[0]} />
            <Stop offset="0.55" stopColor={sky.stops[1]} />
            <Stop offset="0.8" stopColor={sky.stops[2]} />
            <Stop offset="1" stopColor={sky.stops[3]} />
          </LinearGradient>
          <RadialGradient id="sun" cx={sky.at[0]} cy={sky.at[1]} r="0.35">
            <Stop offset="0" stopColor={sky.sun} stopOpacity={sky.glow} />
            <Stop offset="0.25" stopColor={sky.sun} stopOpacity={sky.glow * 0.55} />
            <Stop offset="1" stopColor={sky.sun} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.6" stopColor={theme.page} stopOpacity={0} />
            <Stop offset="1" stopColor={theme.page} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="360" height="250" fill="url(#sk)" />
        <Rect width="360" height="250" fill="url(#sun)" />
        {sky.stars > 0 ? STARS.map(([x, y, r]) => <Circle key={`${x} ${y}`} cx={x} cy={y} r={r} fill={sky.sun} opacity={sky.stars} />) : null}
        <Path d="M0 200 L60 160 L105 182 L160 132 L210 172 L250 150 L300 178 L360 155 L360 250 L0 250Z" fill={sky.far} opacity={0.9} />
        <Path d="M0 222 L70 192 L130 210 L190 178 L240 204 L300 186 L360 206 L360 250 L0 250Z" fill={sky.near} />
        <Rect width="360" height="250" fill={theme.page} opacity={theme.scrim} />
        <Rect width="360" height="250" fill="url(#fade)" />
      </Svg>
    </View>
  );
}
