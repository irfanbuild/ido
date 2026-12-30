import { Tabs } from "expo-router";
import { useWide } from "../../src/screens/layout.ts";
import { TabBar } from "../../src/screens/TabBar.tsx";
import { useTheme } from "../../src/screens/theme.ts";

export default function TabsLayout() {
  const t = useTheme();
  const wide = useWide();
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, tabBarPosition: wide ? "left" : "bottom", sceneStyle: { backgroundColor: t.page } }}>
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="progress" options={{ title: "Progress" }} />
      <Tabs.Screen name="more" options={{ title: "More" }} />
    </Tabs>
  );
}
