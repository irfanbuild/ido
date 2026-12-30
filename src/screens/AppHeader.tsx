// The phone's top row, as Home draws it: avatar to More, the name, the demo chip and sync. A wide window
// has the rail instead, so it is not drawn there.
import { router } from "expo-router";
import { Wordmark } from "../brand/Wordmark.tsx";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useSession, useSessionState } from "../session/provider.tsx";
import { firstName } from "../today/index.ts";
import { Icon } from "./icons.tsx";
import { useTheme } from "./theme.ts";
import { showDemoLabel } from "../demo/clean.ts";

export function AppHeader() {
  const session = useSession();
  const state = useSessionState();
  const theme = useTheme();
  const [syncing, setSyncing] = useState(false);
  if (state.kind !== "connected") return null;
  const name = firstName(state.displayName);
  const sync = async (): Promise<void> => {
    setSyncing(true);
    try { await session.syncNow(); } finally { setSyncing(false); }
  };
  return (
    <View style={s.top}>
      <View style={s.side}>
        <Pressable accessibilityRole="button" accessibilityLabel="Profile and settings" onPress={() => { router.navigate("/more"); }} hitSlop={10}
          style={[s.avatar, { backgroundColor: theme.card, borderColor: theme.line }]}>
          {name ? <Text style={[s.initial, { color: theme.text }]} maxFontSizeMultiplier={1.3}>{name.charAt(0)}</Text> : <Icon name="person" color={theme.text} size={16} />}
        </Pressable>
      </View>
      <Wordmark height={28} variant={theme.mode === "dark" ? "onDark" : "onLight"} />
      <View style={[s.side, s.end]}>
        {showDemoLabel(state.demo) ? (
          <View style={[s.demo, { backgroundColor: theme.card, borderColor: theme.line }]} accessible accessibilityLabel="Demo mode: made-up data, no Garmin account.">
            <Text style={[s.demoText, { color: theme.text }]}>Demo</Text>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={syncing ? "Syncing" : "Sync"} accessibilityState={{ disabled: state.demo === true || syncing, busy: syncing }}
          disabled={state.demo === true || syncing} onPress={() => { void sync(); }} style={s.sync}>
          {syncing ? <ActivityIndicator size="small" color={theme.text} /> : <Icon name="sync" color={theme.text} size={20} />}
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", marginHorizontal: 16 },
  side: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  end: { justifyContent: "flex-end" },
  avatar: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  initial: { fontSize: 15, fontWeight: "700" },
  demo: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  demoText: { fontSize: 15, fontWeight: "700" },
  sync: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
