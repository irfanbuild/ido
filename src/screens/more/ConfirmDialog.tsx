// A question over a dimmed backdrop, the same on the phone and on the web (react-native-web has no
// working Alert). Cancel takes the focus; Android back and Escape cancel (Modal's onRequestClose).
import { useRef, useState } from "react";
import { AccessibilityInfo, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import type { IconName } from "../icons.tsx";
import type { Theme } from "../tokens.ts";
import { Badge, Button } from "./rows.tsx";

export interface Confirm {
  title: string;
  icon: IconName;
  destructive?: boolean;
  lines: string[]; // the second is the one that matters most, in bold; the rest after it are quiet
  action?: string; // without one, the dialog only informs
  onConfirm?: () => void;
}

type Focusable = { focus?: () => void } | null | undefined;

// The open dialog. On the web, closing it (either button or Escape) gives the focus back to whatever
// opened it, after the Modal has gone.
export function useConfirm() {
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const opener = useRef<Focusable>(null);
  const ask = (next: Confirm): void => {
    if (Platform.OS === "web") opener.current = (globalThis as { document?: { activeElement?: Focusable } }).document?.activeElement;
    setConfirm(next);
  };
  const close = (): void => {
    setConfirm(null);
    const back = opener.current;
    opener.current = null;
    if (back) setTimeout(() => back.focus?.(), 0);
  };
  return { confirm, ask, close };
}

export function ConfirmDialog({ theme, confirm, onClose }: { theme: Theme; confirm: Confirm | null; onClose: () => void }) {
  const cancel = useRef<React.ComponentRef<typeof View>>(null);
  if (!confirm) return null;
  // The web focuses the button itself; on the phone the screen reader is moved to it.
  const focusCancel = (): void => {
    const node = cancel.current;
    if (!node) return;
    if (Platform.OS === "web") (node as Focusable)?.focus?.();
    else AccessibilityInfo.sendAccessibilityEvent?.(node, "focus");
  };
  const { title, icon, destructive, lines, action, onConfirm } = confirm;
  return (
    <Modal testID="confirm-modal" transparent statusBarTranslucent navigationBarTranslucent visible animationType="fade" onRequestClose={onClose} onShow={focusCancel}>
      <View style={s.backdrop}>
        <View style={[s.dialog, { backgroundColor: theme.cardOn }]} accessibilityViewIsModal role="dialog" aria-label={title}>
          <ScrollView contentContainerStyle={s.content}>
            <View style={s.head}>
              <Badge color={destructive ? theme.destructive : theme.sleep} icon={icon} />
              <Text style={[s.title, { color: theme.text }]} accessibilityRole="header">{title}</Text>
            </View>
            {lines.map((line, i) => <Text key={line} style={[s.line, { color: i > 1 ? theme.muted : theme.text }, i === 1 ? s.strong : undefined]}>{line}</Text>)}
            <View style={s.buttons}>
              <Button ref={cancel} theme={theme} style={s.grow} kind="outline" label={action ? "Cancel" : "Close"} onPress={onClose} />
              {action ? <Button theme={theme} style={s.grow} kind={destructive ? "destructive" : "primary"} label={action} onPress={() => { onClose(); onConfirm?.(); }} /> : null}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 16 },
  dialog: { width: "100%", maxWidth: 420, maxHeight: "100%", borderRadius: 18 },
  content: { padding: 20, gap: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { flex: 1, fontSize: 22, fontWeight: "700" },
  line: { fontSize: 16, lineHeight: 22 },
  strong: { fontWeight: "700" },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 8 },
  grow: { flexGrow: 1, flexBasis: 120 },
});
