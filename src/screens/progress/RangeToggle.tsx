// Month or 3 months, as Progress and the lift screen show it.
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { RangeChoice } from "../../strength/index.ts";
import type { Theme } from "../tokens.ts";

const RANGES: { choice: RangeChoice; label: string }[] = [{ choice: "month", label: "Month" }, { choice: "quarter", label: "3 months" }];

export function RangeToggle({ theme, choice, pick }: { theme: Theme; choice: RangeChoice; pick: (c: RangeChoice) => void }) {
  return (
    <View style={[s.segments, { backgroundColor: theme.card, borderColor: theme.line }]}>
      {RANGES.map((r) => {
        const selected = r.choice === choice;
        return (
          <Pressable key={r.choice} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => { pick(r.choice); }} style={[s.segment, selected && { backgroundColor: theme.track }]}>
            <Text style={[s.segmentText, { color: selected ? theme.text : theme.muted }]}>{r.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  segments: { flexDirection: "row", marginHorizontal: 12, borderWidth: 1, borderRadius: 999, padding: 0, gap: 4 },
  segment: { flex: 1, minHeight: 44, borderRadius: 999, justifyContent: "center", alignItems: "center" },
  segmentText: { fontSize: 15, fontWeight: "700" },
});
