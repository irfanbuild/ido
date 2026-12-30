// The room a chart really has: measured, as a wide window puts it in a column or a pane.
import { useState } from "react";
import { Platform, useWindowDimensions, type LayoutChangeEvent } from "react-native";

// A browser draws SVG text in a serif unless told; the phone already uses its own font.
export const SVG_FONT = Platform.OS === "web" ? "system-ui, sans-serif" : undefined;

const CARD_INSET = 66; // a card's margins, padding and border, for the first frame
export function useWidth(): [number, (e: LayoutChangeEvent) => void] {
  const window = useWindowDimensions().width;
  const [measured, setMeasured] = useState(0);
  return [measured || window - CARD_INSET, (e) => { setMeasured(Math.floor(e.nativeEvent.layout.width)); }];
}
