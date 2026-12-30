// Registers public/sw.js on the web build so getido.app can be installed and its shell opens offline.
// Only a production build served over https (or from this machine) registers: a dev server's hot reload
// and a plain http page must never get a service worker.
export type SwEnv = {
  production: boolean;
  protocol: string;
  hostname: string;
  serviceWorker?: { register(url: string, options?: { scope?: string }): Promise<unknown> };
};

export const SW_URL = "/sw.js";

export function canRegister(env: SwEnv): boolean {
  if (!env.production || !env.serviceWorker) return false;
  return env.protocol === "https:" || env.hostname === "localhost" || env.hostname === "127.0.0.1";
}

export async function registerServiceWorker(env: SwEnv): Promise<boolean> {
  if (!canRegister(env)) return false;
  try {
    await env.serviceWorker!.register(SW_URL, { scope: "/" });
    return true;
  } catch {
    // The app works without it; there is nothing to tell the user.
    return false;
  }
}

// The browser's own environment, registered after the page has loaded so it never competes with the app's first paint.
export function registerOnLoad(): void {
  // React Native defines `window` but not `window.location`; only a browser page gets past this.
  if (process.env.NODE_ENV !== "production") return;
  if (typeof window === "undefined" || !window.location || typeof document === "undefined" || typeof navigator === "undefined") return;
  const env: SwEnv = {
    production: true,
    protocol: window.location.protocol,
    hostname: window.location.hostname,
    serviceWorker: navigator.serviceWorker,
  };
  if (!canRegister(env)) return;
  const run = () => { void registerServiceWorker(env); };
  if (document.readyState === "complete") run();
  else window.addEventListener("load", run, { once: true });
}
