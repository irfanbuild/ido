// The install store as React state, and the one action every install button shares. Web only: on an Android
// or iOS build the hook says there is nothing to install, so every install UI renders nothing there.
import { createContext, useCallback, useContext, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from "react";
import { Platform, type View } from "react-native";
import { focusElement } from "./focus.ts";
import { install, type InstallState, type InstallStore } from "../../web/install.ts";

// Without a provider the app's own store is used; tests hand in one made from a fake window.
const Ctx = createContext<InstallStore>(install);
export function InstallProvider({ store, children }: { store: InstallStore; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

const NOTHING: InstallState = { canPrompt: false, installed: false, platformHint: "other", canInstall: false };

export function useInstall(): InstallState & { promptInstall: InstallStore["promptInstall"] } {
  const store = useContext(Ctx);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  return { ...(Platform.OS === "web" ? state : NOTHING), promptInstall: store.promptInstall };
}

// Pressing Install: the browser's own prompt where there is one, else the how-to card on iPhone and iPad.
// `buttonRef` goes on the Install button: it keeps focus while the browser's prompt is up (the button stays until
// the user has chosen), and gets it back when the card closes. `expanded` is for the card path only: a button that
// opens the browser's own prompt does not expand anything.
export function useInstallAction(onResult?: (result: "accepted" | "dismissed" | "coach") => void) {
  const state = useInstall();
  const [coach, setCoach] = useState(false);
  const buttonRef = useRef<ComponentRef<typeof View>>(null);
  const press = useCallback(async (): Promise<void> => {
    if (state.canPrompt) {
      const outcome = await state.promptInstall();
      if (outcome !== "unavailable") onResult?.(outcome);
    } else if (state.platformHint !== "other") {
      setCoach(true);
      onResult?.("coach");
    }
  }, [state, onResult]);
  const close = useCallback(() => { setCoach(false); focusElement(buttonRef.current); }, []);
  const open = coach && state.canInstall;
  return { state, coach: open, press, close, buttonRef, expanded: state.canPrompt ? undefined : open };
}
