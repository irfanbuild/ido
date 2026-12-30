// The room a scrolling screen leaves at its end so the last card clears the floating tab bar.
import { useContext } from "react";
import { useWindowDimensions } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { isWide } from "./layout.ts";

export const TAB_BAR_GAP = 12; // from the bottom inset to the bar
const TAB_BAR_ICON_AND_PADDING = 49;
const TAB_BAR_LABEL = 20; // grows with the system font
const BREATHING = 16;

export function useTabBarSpace(): number {
  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const { fontScale, width } = useWindowDimensions();
  if (isWide(width)) return bottom + BREATHING; // the rail is beside the screen, not over it
  return bottom + TAB_BAR_GAP + TAB_BAR_ICON_AND_PADDING + Math.ceil(TAB_BAR_LABEL * fontScale) + BREATHING;
}
