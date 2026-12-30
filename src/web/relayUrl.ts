// The Garmin relay the browser build uses. Metro inlines the variable at bundle time.
export const DEFAULT_RELAY_URL = "https://ido-garmin-relay.irfan-chohdry.workers.dev";

// The password and tokens go to this address, so anything but https stops the app (http is allowed only
// for a relay on your own machine: localhost or 127.0.0.1). A bad value is never swapped for the default: whoever set it meant
// their password to go elsewhere.
export function checkRelayUrl(value: string | undefined): string {
  if (!value) return DEFAULT_RELAY_URL;
  const url = new URL(value);
  if (url.protocol === "https:" || (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1"))) return value;
  throw new Error("EXPO_PUBLIC_RELAY_URL must be an https address (or http://localhost or http://127.0.0.1).");
}

export const RELAY_URL: string = checkRelayUrl(process.env.EXPO_PUBLIC_RELAY_URL);
