// Home tiles: which show on Home, and their order. Every change is saved at once; Home follows.
import { router } from "expo-router";
import { useContext } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { DEFAULT_CARDS, moveCard, toggleCard } from "../../prefs/todayCards.ts";
import { useTodayCards } from "../../prefs/useTodayCards.ts";
import { useSessionState } from "../../session/provider.tsx";
import { NEEDS_SIGN_IN, unavailableTiles } from "../keyLimits.ts";
import { Icon } from "../icons.tsx";
import { useStatusStrip } from "../StatusStrip.tsx";
import { useTheme } from "../theme.ts";
import { TILE_TITLES } from "../../today/index.ts";
import { Card } from "../today/cards.tsx";
import type { Theme } from "../tokens.ts";
import { NARROW_COLUMN } from "../layout.ts";

export const EXPLAINER = "Choose which tiles Home shows, and in what order. Sleep, Body Battery and Stress start off, as the rings already show them. The rings, Today's Focus and the verdict stay as they are.";

const THUMB = "#ffffff"; // reads on the accent and on the muted track, in both palettes
// react-native-web colours the thumb of a switch that is on with its own teal unless told.
const WEB_THUMB = Platform.OS === "web" ? { activeThumbColor: THUMB } : {};
const goBack = (): void => { if (router.canGoBack()) router.back(); else router.replace("/more"); };

function Move({ theme, label, up, disabled, onPress }: { theme: Theme; label: string; up?: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={s.move}>
      <View style={up ? s.up : undefined}><Icon name="chevron" color={disabled ? theme.line : theme.text} size={18} /></View>
    </Pressable>
  );
}

export function TodayCardsScreen() {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const { top, scrollProps, strip } = useStatusStrip();
  const [cards, setCards] = useTodayCards();
  const unavailable = unavailableTiles(useSessionState());
  return (
    <View style={[s.root, { backgroundColor: theme.page }]}>
      <ScrollView contentContainerStyle={[s.screen, { paddingTop: top + 14, paddingBottom: (insets?.bottom ?? 0) + 24 }]} {...scrollProps}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={goBack} style={s.back} hitSlop={10}>
          <Text style={[s.backText, { color: theme.text }]}>‹ Back</Text>
        </Pressable>
        <Text style={[s.title, { color: theme.text }]} accessibilityRole="header">Home tiles</Text>
        <Text style={[s.note, { color: theme.muted }]}>{EXPLAINER}</Text>
        <Card theme={theme}>
          {cards.map(({ key, on }, i) => {
            const title = TILE_TITLES[key];
            const off = unavailable.includes(key);
            return (
              <View key={key} style={s.row}>
                <View style={s.name}>
                  <Text style={[s.label, { color: on && !off ? theme.text : theme.muted }]}>{title}</Text>
                  {off ? <Text style={[s.needs, { color: theme.muted }]}>{NEEDS_SIGN_IN}</Text> : null}
                </View>
                <Move theme={theme} label={`Move ${title} up`} up disabled={i === 0} onPress={() => { setCards(moveCard(cards, key, -1)); }} />
                <Move theme={theme} label={`Move ${title} down`} disabled={i === cards.length - 1} onPress={() => { setCards(moveCard(cards, key, 1)); }} />
                <Switch accessibilityLabel={off ? `${title}, ${NEEDS_SIGN_IN}` : title} value={on && !off} disabled={off} onValueChange={(next) => { setCards(toggleCard(cards, key, next)); }}
                  trackColor={{ false: theme.line, true: theme.charge }} thumbColor={THUMB} ios_backgroundColor={theme.line} {...WEB_THUMB} />
              </View>
            );
          })}
        </Card>
        <Text style={[s.note, { color: theme.muted }]}>A tile appears once there is something to show: My Day needs an activity, Streak a strength session, the others a number from Garmin.</Text>
        <Pressable accessibilityRole="button" onPress={() => { setCards(DEFAULT_CARDS); }} style={s.reset}>
          <Text style={[s.resetText, { color: theme.text }]}>Reset to defaults</Text>
        </Pressable>
      </ScrollView>
      {strip}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  screen: { ...NARROW_COLUMN, gap: 12 },
  back: { alignSelf: "flex-start", marginHorizontal: 16, paddingVertical: 4 },
  backText: { fontSize: 15, fontWeight: "600" },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, marginHorizontal: 16 },
  note: { fontSize: 15, lineHeight: 21, marginHorizontal: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 48 },
  name: { flex: 1 },
  label: { fontSize: 16 },
  needs: { fontSize: 15, lineHeight: 21 },
  move: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  up: { transform: [{ rotate: "180deg" }] },
  reset: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: 16 },
  resetText: { fontSize: 15, fontWeight: "700" },
});
