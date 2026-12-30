// x-www-form-urlencoded with RFC 3986 escapes, and Basic auth for an ASCII client id.
import { base64 } from "@scure/base";

export const enc = (s: string): string =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
export const formEncode = (p: [string, string][]): string => p.map(([k, v]) => `${enc(k)}=${enc(v)}`).join("&");

// Garmin's DI token endpoint takes the client id as the Basic user with an empty password.
export function basicAuth(clientId: string): string {
  if (!/^[\x20-\x7e]*$/.test(clientId)) throw new Error("client id must be ASCII");
  return "Basic " + base64.encode(Uint8Array.from(`${clientId}:`, (c) => c.charCodeAt(0)));
}
