// Tells the other tabs of this browser that the sign-in changed here (a sign-in or a disconnect). Uses
// BroadcastChannel, or a localStorage write, whose "storage" event fires in every other tab.
const NAME = "ido-session";
const STORAGE_KEY = "ido.sessionChanged";

export interface TabSignal {
  announce(): void;
  onOtherTab(listener: () => void): void;
}

interface Globals {
  BroadcastChannel?: typeof BroadcastChannel;
  localStorage?: Pick<Storage, "setItem">;
  addEventListener?: (type: "storage", listener: (e: { key: string | null }) => void) => void;
}

export function createTabSignal(env: Globals = globalThis as Globals): TabSignal {
  if (env.BroadcastChannel) {
    const channel = new env.BroadcastChannel(NAME); // a channel never hears its own posts
    (channel as { unref?: () => void }).unref?.(); // Node, under Jest
    return {
      announce: () => channel.postMessage("changed"),
      onOtherTab: (listener) => { channel.onmessage = () => listener(); },
    };
  }
  return {
    announce() {
      try { env.localStorage?.setItem(STORAGE_KEY, `${Date.now()} ${Math.random()}`); } catch { /* blocked storage */ }
    },
    onOtherTab(listener) { env.addEventListener?.("storage", (e) => { if (e.key === STORAGE_KEY) listener(); }); },
  };
}
