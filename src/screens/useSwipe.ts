// A sideways swipe over a screen: left is the next one (1), right the one before (-1). A mostly vertical
// drag is left to the scroll, and the chart keeps its own drags.
import { useRef, useState } from "react";
import { PanResponder } from "react-native";
import { swipeStep } from "../today/period.ts";

export const SWIPE_START = 24; // sideways movement before the screen takes the touch

export function useSwipe(onSwipe: (step: 1 | -1) => void) {
  const latest = useRef(onSwipe);
  latest.current = onSwipe;
  const [responder] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > SWIPE_START && Math.abs(g.dx) > 2 * Math.abs(g.dy),
    onPanResponderRelease: (_, g) => { const step = swipeStep(g.dx, g.dy); if (step !== 0) latest.current(step); },
  }));
  return responder.panHandlers;
}
