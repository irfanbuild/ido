// Home's tiles, `columns` to a row. What a tile says is src/today/tiles.ts; this only draws it.
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { CardKey } from "../../prefs/todayCards.ts";
import { WEEKLY_TARGET } from "../../streaks/index.ts";
import type { Target, Tile } from "../../today/index.ts";
import { Icon, type IconName } from "../icons.tsx";
import type { Theme } from "../tokens.ts";
import { OPEN_HINT } from "./cards.tsx";
import { statusColor } from "./palette.ts";
import { Sparkline } from "./Sparkline.tsx";
import { paneOpener } from "./usePane.ts";

export const TILE_ICONS: Record<CardKey, IconName> = {
  activity: "calendar", streak: "flame", hrv: "heartPulse", rhr: "heart", steps: "footprints",
  readiness: "dial", sleep: "moon", charge: "bolt", stress: "wave",
};

function TileView({ tile, theme, selected, open }: { tile: Tile; theme: Theme; selected: boolean; open: (target: Target, from?: string) => void }) {
  const { target, spark, level, done } = tile;
  const style = [s.tile, { backgroundColor: theme.card, borderColor: selected ? theme.text : theme.line }];
  const body = (
    <>
      <View style={s.head}>
        <Icon name={TILE_ICONS[tile.key]} color={theme.muted} size={20} />
        <Text style={[s.title, { color: theme.text }]}>{tile.title}</Text>
      </View>
      {tile.value === "" ? null : (
        <Text style={[s.value, { color: theme.text }]}>{tile.value}{tile.unit === "" ? "" : <Text style={[s.unit, { color: theme.muted }]}>{` ${tile.unit}`}</Text>}</Text>
      )}
      {done === undefined ? null : (
        <View style={s.dots}>
          {Array.from({ length: WEEKLY_TARGET }, (_, i) => (
            <View key={i} testID={i < done ? "dot-done" : "dot-open"} style={[s.dot, { borderColor: i < done ? theme.charge : theme.muted, backgroundColor: i < done ? theme.charge : "transparent" }]} />
          ))}
        </View>
      )}
      {tile.words === "" ? null : <Text style={[s.words, { color: statusColor(level, theme) }]}>{tile.words}</Text>}
      {spark === null ? null : <View style={s.spark}><Sparkline theme={theme} color={statusColor(level, theme)} spark={spark} /></View>}
    </>
  );
  if (target === null) return <View testID={`tile-${tile.key}`} style={style} accessible accessibilityLabel={tile.spoken}>{body}</View>;
  return (
    <Pressable testID={`tile-${tile.key}`} style={style} accessibilityRole="button" accessibilityLabel={tile.spoken} accessibilityHint={OPEN_HINT}
      nativeID={paneOpener(tile.key)} accessibilityState={{ selected }} onPress={() => { open(target, tile.key); }}>
      {body}
    </Pressable>
  );
}

export function TileGrid({ tiles, columns, theme, selected, open }: { tiles: Tile[]; columns: number; theme: Theme; selected: Target | null; open: (target: Target, from?: string) => void }) {
  const rows = Array.from({ length: Math.ceil(tiles.length / columns) }, (_, i) => tiles.slice(i * columns, (i + 1) * columns));
  return (
    <View style={s.grid}>
      {rows.map((row) => (
        <View key={row[0]!.key} testID="tile-row" style={s.row}>
          {row.map((tile) => <TileView key={tile.key} tile={tile} theme={theme} selected={tile.target !== null && tile.target === selected} open={open} />)}
          {Array.from({ length: columns - row.length }, (_, i) => <View key={i} style={s.filler} />)}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { gap: 10, marginHorizontal: 12 },
  row: { flexDirection: "row", gap: 10 },
  tile: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 20, padding: 12, gap: 3 },
  filler: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, fontSize: 15, lineHeight: 19, fontWeight: "700" },
  value: { fontSize: 28, fontWeight: "700", letterSpacing: -0.6 },
  unit: { fontSize: 15, fontWeight: "600", letterSpacing: 0 },
  words: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  spark: { marginTop: "auto", paddingTop: 4 },
  dots: { flexDirection: "row", gap: 8, paddingVertical: 3 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
});
