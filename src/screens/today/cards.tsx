// The card shell the screens share, and the day's activities as cards.
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { ActivityRow } from "../../today/index.ts";
import type { Theme } from "../tokens.ts";

export const NOTHING_TEXT = "Nothing logged yet today.";
export const OPEN_HINT = "Shows detail";

export function Card({ theme, spoken, onPress, children }: { theme: Theme; spoken?: string; onPress?: () => void; children: React.ReactNode }) {
  const style = [s.card, { backgroundColor: theme.card, borderColor: theme.line }];
  if (onPress) return <Pressable style={style} accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={OPEN_HINT} onPress={onPress}>{children}</Pressable>;
  return <View style={style} accessible={spoken !== undefined} accessibilityLabel={spoken}>{children}</View>;
}

// Garmin's own name, the type under it, sets, duration, calories and average heart rate.
export function Activities({ theme, earlier, rows }: { theme: Theme; earlier: boolean; rows: ActivityRow[] }) {
  if (rows.length === 0) return <Card theme={theme}><Text style={[s.body, { color: theme.body }]}>{earlier ? "Nothing logged that day." : NOTHING_TEXT}</Text></Card>;
  return (
    <>
      {rows.map((r) => (
        <Card key={r.id} theme={theme} spoken={[r.title, r.kind, r.detail, r.heartRate === null ? "" : `${Math.round(r.heartRate)} bpm average`].filter((x) => x !== "").join(". ")}>
          <View style={s.split}>
            <View style={s.grow}>
              <Text style={[s.title, { color: theme.text }]}>{r.title}</Text>
              {r.kind === "" ? null : <Text style={[s.body, { color: theme.muted }]}>{r.kind}</Text>}
              <Text style={[s.body, s.strong, { color: theme.text }]}>{r.detail}</Text>
            </View>
            {r.heartRate === null ? null : (
              <View style={s.right}>
                <Text style={[s.rightValue, { color: theme.text }]}>{Math.round(r.heartRate)}</Text>
                <Text style={[s.body, { color: theme.muted }]}>bpm avg</Text>
              </View>
            )}
          </View>
        </Card>
      ))}
    </>
  );
}

const s = StyleSheet.create({
  card: { marginHorizontal: 12, borderWidth: 1, borderRadius: 20, padding: 14, gap: 4 },
  title: { fontSize: 16, fontWeight: "700" },
  body: { fontSize: 15, lineHeight: 21 },
  strong: { fontWeight: "600" },
  split: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: 12 },
  grow: { flex: 1, gap: 2 },
  right: { alignItems: "flex-end" },
  rightValue: { fontSize: 20, fontWeight: "700" },
});
