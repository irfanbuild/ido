// Once a screen is scrolled, the status icons get the page colour behind them. Spread `scrollProps` on the
// screen's ScrollView and render `strip` after it, inside a full-screen parent.
import { useContext, useState } from "react";
import { StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { useTheme } from "./theme.ts";

export function useStatusStrip() {
  const theme = useTheme();
  const top = useContext(SafeAreaInsetsContext)?.top ?? 0;
  const [scrolled, setScrolled] = useState(false);
  return {
    top,
    scrollProps: {
      scrollEventThrottle: 32,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>): void => { setScrolled(e.nativeEvent.contentOffset.y > 4); },
    },
    strip: scrolled && top > 0 ? <View testID="status-strip" pointerEvents="none" style={[s.strip, { height: top, backgroundColor: theme.page }]} /> : null,
  };
}

const s = StyleSheet.create({
  strip: { position: "absolute", top: 0, left: 0, right: 0, opacity: 0.94 },
});
