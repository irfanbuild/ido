// Builds the safe diagnostic a Blocked error carries. Everything that could identify the user or
// grant access is removed before the text is cut to length: the values passed in `secrets`
// (username, password, MFA code, consumer key and tokens), any email address, Garmin ticket,
// key=value pair with a sensitive key, HTML value attribute and long opaque string.
import type { BlockedDiagnostic, BlockedKind, BlockedStep } from "./errors.ts";

const EXCERPT_MAX = 200;
const SENSITIVE_KEYS = "ticket|service_ticket|token|oauth_[a-z_]+|access_token|refresh_token|mfa_token|_csrf|csrf|password|username|email|login|session|code|mfa-code|key|secret|consumer_[a-z_]+";

export function scrub(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join("[redacted]");
  return out
    .replace(/[^\s"'<>@=&?]+(?:@|%40)[^\s"'<>@&?]+\.[^\s"'<>@&?]+/gi, "[email]")
    .replace(/\bST-[\w-]+/g, "[ticket]")
    .replace(new RegExp(`\\b(${SENSITIVE_KEYS})(["']?\\s*[=:]\\s*["']?)[^&\\s"',}<]+`, "gi"), "$1$2[redacted]")
    .replace(/\bvalue\s*=\s*("[^"]*"|'[^']*')/gi, 'value="[redacted]"')
    .replace(/\b(Bearer|OAuth|ApiKey)\s+\S+/g, "$1 [redacted]")
    .replace(/[A-Za-z0-9+_.~=-]{24,}/g, "[redacted]");
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
export const pageTitle = (body: string): string => decode(/<title[^>]*>([^<]*)<\/title>/i.exec(body)?.[1] ?? "").trim();

export function excerpt(body: string, secrets: readonly string[] = []): string {
  const title = pageTitle(body);
  const text = title || decode(body.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<[^>]*>/g, " "));
  // Scrub the raw text first, then the collapsed text against collapsed secrets too: collapsing whitespace
  // first would turn "my  secret" into "my secret" and the password would no longer match.
  const collapsedSecrets = secrets.map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length > 0);
  return scrub(scrub(text, secrets).replace(/\s+/g, " ").trim(), [...secrets, ...collapsedSecrets]).slice(0, EXCERPT_MAX);
}

export const isLoginForm = (body: string): boolean => /<input[^>]+name=["'](username|password)["']/i.test(body);

export function kindOf(status: number, headers: Headers, body: string): BlockedKind {
  const title = pageTitle(body);
  if (status === 429) return "http-429";
  if (headers.get("cf-mitigated") === "challenge" || /just a moment|attention required|cloudflare/i.test(title) || /cf-chl|challenge-platform|cf_chl_opt|__cf_chl/i.test(body)) return "cloudflare";
  if (/captcha|turnstile|verify you are (a )?human|are you a robot|unusual (traffic|activity)/i.test(body)) return "challenge-page";
  if (/locked/i.test(title)) return "account-locked";
  if (status === 403) return "http-403";
  if (status < 200 || status > 299) return "http-status";
  if (isLoginForm(body)) return "login-page-reserved";
  return "unknown";
}

// The final URL after redirects; falls back to the requested URL when the runtime leaves it empty.
export function diagnose(step: BlockedStep, requestUrl: string, res: Response, body: string, secrets: readonly string[]): BlockedDiagnostic {
  const m = /^https?:\/\/([^/:?#]+)(?::\d+)?([^?#]*)/i.exec(res.url || requestUrl);
  return {
    step,
    host: (m?.[1] ?? "").toLowerCase(),
    path: scrub(m?.[2] || "/", secrets),
    status: res.status,
    kind: kindOf(res.status, res.headers, body),
    server: scrub(res.headers.get("server") ?? "", secrets).slice(0, 40),
    cfRay: res.headers.has("cf-ray"),
    excerpt: excerpt(body, secrets),
  };
}

export function formatDiagnostic(d: BlockedDiagnostic): string {
  return [
    `step: ${d.step}`, `host: ${d.host}`, `path: ${d.path}`, `HTTP ${d.status}`, `kind: ${d.kind}`,
    `server: ${d.server || "(none)"}`, `cf-ray: ${d.cfRay ? "yes" : "no"}`, `excerpt: ${JSON.stringify(d.excerpt)}`,
  ].join("\n");
}
