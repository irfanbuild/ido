// What a person reads for each typed sign-in error from src/garmin/auth. One place, so every
// message is checked by one test. None repeats a username, password, token or URL.
import { KeyRefusedForNow, MalformedKey } from "../../garmin/auth/errors.ts";

export const GENERIC_ERROR = "Something went wrong. Try again later.";
const ROUTE_UNAVAILABLE = "Garmin is not available through this app right now. Try again later. The app will not keep retrying.";

const MESSAGES: Record<string, string> = {
  InvalidCredentials: "Garmin did not accept that username or password. Check them and try again.",
  MfaInvalid: "Garmin did not accept that verification code. Sign in again to get a new one.",
  MfaRequired: "Garmin asked for a verification code. Sign in again and enter it.",
  NotSignedIn: "Your Garmin sign-in has ended. Sign in again.",
  RateLimited: "Garmin says there were too many attempts. Wait a while before trying again.",
  Blocked: ROUTE_UNAVAILABLE,
  HostNotAllowed: ROUTE_UNAVAILABLE,
  Network: "Could not reach Garmin. Check your connection and try again.",
};

// The same errors when a Personal API key was in use.
const KEY_MESSAGES: Record<string, string> = {
  InvalidCredentials: "Garmin did not accept that Personal API key. Check that you copied all of it and that it has not expired.",
  NotSignedIn: "Garmin no longer accepts your Personal API key. Create a new one in Garmin Connect and connect again.",
};

export const isKeyError = (error: unknown): boolean => error instanceof Error && (error as Error & { via?: unknown }).via === "key";

// Errors that word themselves (src/garmin/auth errors).
const ownWords = (error: unknown): string | undefined => (error instanceof MalformedKey || error instanceof KeyRefusedForNow ? error.message : undefined);

export function describeError(error: unknown): string {
  const code = error instanceof Error ? error.name : "";
  return ownWords(error) ?? (isKeyError(error) ? KEY_MESSAGES[code] : undefined) ?? MESSAGES[code] ?? GENERIC_ERROR;
}
