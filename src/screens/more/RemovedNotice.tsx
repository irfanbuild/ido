// Shown over the connect flow after a disconnect, once it is known what was deleted.
import { useState } from "react";
import { WORDS } from "../../platform/words";
import { useSessionState } from "../../session/provider.tsx";
import { useTheme } from "../theme.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

export function RemovedNotice() {
  const state = useSessionState();
  const theme = useTheme();
  const [seen, setSeen] = useState<object | null>(null);
  if (state.kind !== "signedOut" || state.removed === undefined || seen === state) return null;
  return <ConfirmDialog theme={theme} onClose={() => setSeen(state)} confirm={state.removed
    ? { title: "Deleted", icon: "tick", lines: ["iDo's saved history and Garmin connection were removed."] }
    : { title: "History not deleted", icon: "trash", destructive: true, lines: ["You are signed out, but iDo could not delete the saved history.", WORDS.clearStorage] }} />;
}
