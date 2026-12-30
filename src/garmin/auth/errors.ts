// Typed sign-in errors. Each message is one line, safe to show a user, and never holds a password,
// token or URL.
export class GarminAuthError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = code;
    this.code = code;
  }
}
// What was being used when Garmin said no: the password sign-in, or a Personal API key.
export type CredentialKind = "password" | "key";
export class InvalidCredentials extends GarminAuthError {
  readonly via: CredentialKind;
  readonly status: number | undefined; // the HTTP status that refused a key, when one did
  constructor(via: CredentialKind = "password", status?: number) {
    super("InvalidCredentials", via === "key" ? "Garmin did not accept that Personal API key." : "Garmin did not accept that username or password.");
    this.via = via;
    this.status = status;
  }
}
// A value that cannot be a key, refused here before anything is sent.
export class MalformedKey extends InvalidCredentials {
  constructor() {
    super("key");
    this.message = "That does not look like a Personal API key. Copy it again from Garmin Connect.";
  }
}
export class MfaRequired extends GarminAuthError {
  constructor() { super("MfaRequired", "Garmin asked for a verification code."); }
}
export class MfaInvalid extends GarminAuthError {
  constructor() { super("MfaInvalid", "Garmin did not accept that verification code."); }
}
export class NotSignedIn extends GarminAuthError {
  readonly via: CredentialKind;
  constructor(via: CredentialKind = "password") {
    super("NotSignedIn", via === "key" ? "Garmin no longer accepts your Personal API key. Connect again with a new one." : "You are not signed in to Garmin. Sign in again.");
    this.via = via;
  }
}
// A stored key refused with a 403: it stays on the device, as the refusal may pass.
export class KeyRefusedForNow extends NotSignedIn {
  constructor() {
    super("key");
    this.message = "Garmin refused your Personal API key for now. Try again later, or create a new key if it keeps happening.";
  }
}
export class RateLimited extends GarminAuthError {
  readonly retryAfterSeconds: number | undefined;
  constructor(retryAfterSeconds?: number) {
    super("RateLimited", "Garmin says too many attempts. Wait before trying again.");
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// Where a refusal happened and what Garmin sent back, with every email, token and secret removed
// (see diagnostics.ts). Safe to print and to paste into a ticket.
export type BlockedStep = "sso-embed" | "sso-signin-page" | "sso-signin-submit" | "sso-mfa-request" | "sso-mfa-submit" | "di-exchange" | "di-refresh" | "profile" | "key-exchange" | "key-profile";
export type BlockedKind = "cloudflare" | "challenge-page" | "account-locked" | "http-403" | "http-429" | "http-status" | "login-page-reserved" | "unknown";
export interface BlockedDiagnostic {
  step: BlockedStep;
  host: string; // host of the final URL after redirects
  path: string; // path of the final URL, no query
  status: number;
  kind: BlockedKind;
  server: string; // the Server header, or ""
  cfRay: boolean; // a Cloudflare cf-ray header was present
  excerpt: string; // page title, else the start of the visible text, at most 200 characters, scrubbed
}
export class Blocked extends GarminAuthError {
  readonly diagnostic: BlockedDiagnostic | undefined;
  constructor(diagnostic?: BlockedDiagnostic) {
    super("Blocked", "Garmin refused this sign-in route. Do not retry in a loop.");
    this.diagnostic = diagnostic;
  }
}
export class HostNotAllowed extends GarminAuthError {
  constructor() { super("HostNotAllowed", "A request to a host that is not allowed was stopped."); }
}
export class Network extends GarminAuthError {
  constructor() { super("Network", "Could not reach Garmin. Check the connection and try again."); }
}
