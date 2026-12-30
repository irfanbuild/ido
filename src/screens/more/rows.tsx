// The pieces of More: titled cards, rows with an icon, buttons, the theme segment and the footer.
// Text is at least 15 and every target at least 44.
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Wordmark } from "../../brand/Wordmark.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { withAlpha, type Theme } from "../tokens.ts";

export function Section({ theme, title, children, style }: { theme: Theme; title: string; children: React.ReactNode; style?: object }) {
  return (
    <View style={[s.section, style]} testID={`section-${title}`}>
      <Text style={[s.heading, { color: theme.text }]} accessibilityRole="header">{title}</Text>
      <View style={[s.card, { backgroundColor: theme.card, borderColor: theme.line }]}>{children}</View>
    </View>
  );
}

export const Divider = ({ theme }: { theme: Theme }) => <View style={[s.divider, { backgroundColor: theme.line }]} />;

export function Note({ theme, text, color }: { theme: Theme; text: string; color?: string }) {
  return <Text style={[s.note, { color: color ?? theme.muted }]}>{text}</Text>;
}

// An icon, a title with an optional line under it, and a chevron.
export function Item({ ref, theme, icon, title, sub, color, disabled, expanded, role = "button", onPress }: {
  theme: Theme; icon: IconName; title: string; sub?: string; color?: string; disabled?: boolean; expanded?: boolean; role?: "button" | "link"; onPress: () => void; ref?: React.Ref<React.ComponentRef<typeof View>>;
}) {
  const ink = disabled ? theme.muted : color ?? theme.text;
  return (
    <Pressable ref={ref} accessibilityRole={role} accessibilityLabel={title} accessibilityState={{ disabled: disabled === true, ...(expanded === undefined ? {} : { expanded }) }} disabled={disabled} onPress={onPress} style={s.item}>
      <Icon name={icon} color={ink} size={22} />
      <View style={s.grow}>
        <Text style={[s.title, { color: ink }]}>{title}</Text>
        {sub === undefined ? null : <Text style={[s.note, { color: theme.muted }]}>{sub}</Text>}
      </View>
      {disabled ? null : <View style={s.forward}><Icon name="chevron" color={theme.muted} size={18} /></View>}
    </Pressable>
  );
}

export function Button({ ref, theme, label, icon, kind = "primary", disabled, onPress, style }: {
  theme: Theme; label: string; icon?: IconName; kind?: "primary" | "outline" | "destructive"; disabled?: boolean; onPress: () => void; style?: object; ref?: React.Ref<React.ComponentRef<typeof View>>;
}) {
  const fill = kind === "primary" ? theme.buttonBg : kind === "destructive" ? theme.destructive : "transparent";
  const ink = kind === "primary" ? theme.buttonText : kind === "destructive" ? theme.onDestructive : theme.text;
  return (
    <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled === true }} disabled={disabled} onPress={onPress}
      style={[s.button, { backgroundColor: fill, borderColor: kind === "outline" ? theme.line : fill }, disabled ? s.dim : undefined, style]}>
      {icon ? <Icon name={icon} color={ink} size={20} /> : null}
      <Text style={[s.buttonText, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

export function Segment<T extends string>({ theme, label, options, selected, onSelect }: { theme: Theme; label: string; options: { value: T; label: string }[]; selected: T; onSelect: (value: T) => void }) {
  return (
    <View style={s.block}>
      <Text style={[s.title, { color: theme.text }]}>{label}</Text>
      <View style={[s.options, { borderColor: theme.line, backgroundColor: theme.page }]} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((o) => {
          const on = o.value === selected;
          return (
            <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label} onPress={() => onSelect(o.value)}
              style={[s.option, on ? { backgroundColor: theme.buttonBg } : undefined]}>
              <Text style={[s.optionText, { color: on ? theme.buttonText : theme.muted }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// The green (or amber) disc beside the account name.
export function Badge({ color, icon }: { color: string; icon: IconName }) {
  return <View style={[s.badge, { backgroundColor: withAlpha(color, 0.14) }]}><Icon name={icon} color={color} size={22} /></View>;
}

export function TextLink({ theme, label, role = "link", expanded, color, onPress }: { theme: Theme; label: string; role?: "link" | "button"; expanded?: boolean; color?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} {...(expanded === undefined ? {} : { accessibilityState: { expanded } })} onPress={onPress} style={s.link}>
      <Text style={[s.note, s.strong, { color: color ?? theme.sleep }]}>{label}</Text>
    </Pressable>
  );
}

export function Footer({ theme, children }: { theme: Theme; children: React.ReactNode }) {
  return (
    <View style={s.footer} testID="more-footer">
      <Wordmark height={30} variant={theme.mode === "dark" ? "onDark" : "onLight"} />
      <Text style={[s.title, s.centre, { color: theme.muted }]}>Free and open source</Text>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  section: { gap: 8 },
  heading: { fontSize: 20, fontWeight: "700", marginHorizontal: 16 },
  card: { marginHorizontal: 16, borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8 },
  divider: { height: 1 },
  block: { gap: 8, paddingVertical: 8 },
  note: { fontSize: 15, lineHeight: 21 },
  title: { fontSize: 16, fontWeight: "600" },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  grow: { flex: 1 },
  item: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56, paddingVertical: 8 },
  forward: { transform: [{ rotate: "-90deg" }] },
  button: { flexDirection: "row", gap: 8, minHeight: 48, borderWidth: 1, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, paddingVertical: 8 },
  buttonText: { fontSize: 16, fontWeight: "700" },
  dim: { opacity: 0.6 },
  options: { flexDirection: "row", gap: 4, borderWidth: 1, borderRadius: 24, padding: 4 },
  option: { flex: 1, minHeight: 44, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  optionText: { fontSize: 15, fontWeight: "700" },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  link: { minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center" },
  footer: { alignItems: "center", gap: 4, marginHorizontal: 16, marginTop: 8 },
  wordmark: { fontSize: 28, fontWeight: "700" },
});
