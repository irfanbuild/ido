// What the right pane shows on a wide window. It closes when the window gets narrow; on the web Escape
// closes it too, and closing puts the focus back on what opened it.
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import type { Target } from "../../today/index.ts";

// The DOM id of an element that opens the pane, so focus can go back to it after it is redrawn.
export const paneOpener = (id: string): string => `open-${id}`;

// `T` is what can be opened: Home's targets, or a lift on Progress. `from` names the element that opened
// it (a tile key, a ring, a lift key), by default the target itself.
export function usePane<T = Target>(wide: boolean) {
  const [selected, setSelected] = useState<T | null>(null);
  const opener = useRef(""); // its id: the element itself is redrawn when the columns change
  const giveBack = useRef(false);
  const open = useCallback((target: T, from: string = String(target)): void => {
    opener.current = paneOpener(from);
    setSelected(target);
  }, []);
  const close = useCallback((): void => { giveBack.current = true; setSelected(null); }, []);
  if (!wide && selected !== null) setSelected(null); // during render, so a narrow window never draws it
  const pane = wide ? selected : null;
  useEffect(() => {
    if (Platform.OS !== "web" || pane === null) return;
    const onKey = (e: KeyboardEvent): void => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); };
  }, [pane, close]);
  useEffect(() => {
    if (pane !== null || !giveBack.current) return;
    giveBack.current = false;
    if (Platform.OS !== "web") return;
    document.getElementById(opener.current)?.focus();
  }, [pane]);
  return { pane, open, close };
}
