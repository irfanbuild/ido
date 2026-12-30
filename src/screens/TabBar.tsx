// The floating tab bar of the v6 look: a rounded bar over the bottom of the screen. On a wide window it is
// a rail down the left instead (app/(tabs)/_layout.tsx puts it there).
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "./icons.tsx";
import { RAIL_WIDTH, useWide } from "./layout.ts";
import { TAB_BAR_GAP } from "./tabSpace.ts";
import { useTheme } from "./theme.ts";

const ICONS: Record<string, "home" | "progress" | "more"> = { index: "home", progress: "progress", more: "more" };

export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const t = useTheme();
  const wide = useWide();
  return (
    <View testID={wide ? "tab-rail" : "tab-bar"} accessibilityRole="tablist"
      style={[wide ? [s.rail, { paddingTop: insets.top + 16 }] : [s.bar, { bottom: insets.bottom + TAB_BAR_GAP }], { backgroundColor: t.tabBar, borderColor: t.line }]}>
      {state.routes.map((route, i) => {
        const focused = state.index === i;
        const title = descriptors[route.key]?.options.title ?? route.name;
        const color = focused ? t.charge : t.muted;
        const press = (): void => {
          const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        return (
          <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={title} onPress={press} style={wide ? s.railTab : s.tab}>
            <Icon name={ICONS[route.name] ?? "more"} color={color} size={20} />
            <Text style={[s.label, { color }]}>{title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  bar: { position: "absolute", left: 12, right: 12, flexDirection: "row", justifyContent: "space-around", padding: 6, borderRadius: 24, borderWidth: 1, elevation: 6 },
  rail: { width: RAIL_WIDTH, borderRightWidth: 1, gap: 8, paddingHorizontal: 6 },
  railTab: { alignItems: "center", gap: 4, paddingVertical: 12 },
  tab: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 6 },
  label: { fontSize: 15, fontWeight: "600" },
});
