// The two layouts: a phone, and a wide window (web and tablet) with a left rail, more tiles per row and the
// detail beside the grid.
import { useWindowDimensions } from "react-native";

export const WIDE_WIDTH = 900;
export const MEDIUM_WIDTH = 600; // between this and wide, the connect flow is one centred column
export const XWIDE_WIDTH = 1280;
export const RAIL_WIDTH = 96;

export const isWide = (width: number): boolean => width >= WIDE_WIDTH;
export const paneWidth = (width: number): number => Math.round(Math.min(440, Math.max(320, width * 0.32)));
// A wide window counts columns by the room left for the grid beside the rail and, when open, the pane.
export function tileColumns(width: number, paneOpen = false): number {
  if (!isWide(width)) return 2;
  const room = width - RAIL_WIDTH - (paneOpen ? paneWidth(width) : 0);
  return room >= XWIDE_WIDTH - RAIL_WIDTH ? 4 : room >= WIDE_WIDTH - RAIL_WIDTH ? 3 : 2;
}
// Stack screens have the whole window: they keep a centred column, as More does, so text and charts
// never run edge to edge. A phone and the right pane are narrower than either, so nothing changes there.
const centred = (maxWidth: number) => ({ width: "100%", maxWidth, alignSelf: "center" }) as const;
export const PAGE_COLUMN = centred(926); // detail with a chart: 894 of cards and 16 a side
export const NARROW_COLUMN = centred(640); // lists and words
export const useWide = (): boolean => isWide(useWindowDimensions().width);
