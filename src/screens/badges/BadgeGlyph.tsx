// One line drawing per badge, on the same 24 unit grid as icons.tsx.
import Svg, { Path } from "react-native-svg";
import type { BadgeId } from "../../streaks/index.ts";

const PATHS: Record<BadgeId, string> = {
  ten: "M5 5v14M9 5v14M13 5v14M17 5v14M2.5 16.5l17-9", // a bundle of tally marks
  fifty: "M4 18h16v3H4zM6 12.5h12v3H6zM8 7h8v3H8zM12 2v2", // a tall stack of plates
  steady: "M3 12h18M5 9v6M9.700 9v6M14.300 9v6M19 9v6", // an even beat
  "volume-doubled": "M3 21h18M5 21v-6h5v6M14 21V9h5v12M5 8l4-4M9 8V4H5", // one bar, then twice the height
  "first-pr": "M3 21l7-10 4 5 2-2 5 7zM10 11V3l6 2.500-6 2.500", // a flag on a peak
};

export function BadgeGlyph({ id, color, size = 26 }: { id: BadgeId; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={PATHS[id]} />
    </Svg>
  );
}
