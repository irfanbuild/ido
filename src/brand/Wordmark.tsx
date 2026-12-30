// The iDo wordmark, drawn from assets/brand/ido-wordmark-*-transparent.svg: path data and the slant
// transform are copied as they are. Brand green is for the logo and brand accents only; health states
// use their own colours.
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

export const BRAND_INK = "#111418";
export const BRAND_GREEN = "#00C76A";

const TRANSFORM = "matrix(1.55000000 0 -0.32946267 1.55000000 93.88515868 -65.00000000)";
const I_AND_D = "M 62 142 H 144 V 344 H 62 Z M 184 84 C 184 68 197 56 213 56 H 339 C 432 56 496 113 496 200 C 496 287 432 344 339 344 H 184 Z M 266 134 H 338 C 385 134 414 159 414 200 C 414 241 385 266 338 266 H 266 Z";
const DOT = "M 82 56 H 124 C 135 56 144 65 144 76 V 96 C 144 107 135 116 124 116 H 82 C 71 116 62 107 62 96 V 76 C 62 65 71 56 82 56 Z";
const O = "M 632 142 H 656 C 721 142 766 183 766 243 C 766 303 721 344 656 344 H 632 C 567 344 522 303 522 243 C 522 183 567 142 632 142 Z M 633 211 C 611 211 596 224 596 243 C 596 262 611 275 633 275 H 655 C 677 275 692 262 692 243 C 692 224 677 211 655 211 Z";

// The masters' artboard has a margin; this box is the glyphs alone, so `height` is the visible height.
const BOX = { x: 76.6, y: 21.8, width: 1128.5, height: 446.4 };

// `header`: Home's top row is the page heading; elsewhere (Progress's top row, the More footer) it is an image.
export function Wordmark({ height = 26, variant = "onLight", header = false }: { height?: number; variant?: "onLight" | "onDark"; header?: boolean }) {
  const ink = variant === "onDark" ? "#FFFFFF" : BRAND_INK;
  return (
    <View accessible accessibilityRole={header ? "header" : "image"} accessibilityLabel="iDo">
      <Svg width={(height * BOX.width) / BOX.height} height={height} viewBox={`${BOX.x} ${BOX.y} ${BOX.width} ${BOX.height}`}>
        <Path d={I_AND_D} transform={TRANSFORM} fill={ink} fillRule="evenodd" />
        <Path d={DOT} transform={TRANSFORM} fill={BRAND_GREEN} />
        <Path d={O} transform={TRANSFORM} fill={ink} fillRule="evenodd" />
      </Svg>
    </View>
  );
}
