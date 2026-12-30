// Made-up pages and values. Nothing here is a real token, name or id.
export const PASSWORD = "pw-SENTINEL-4471";
export const USERNAME = "tester@example.invalid";
export const MFA_CODE = "123456";
export const TICKET = "ST-FIXTURE-0001-abc";
export const ticketUrl = `https://sso.garmin.com/sso/embed?ticket=${TICKET}`;
const doc = (title: string, body: string) => `<html><head><title>${title}</title></head><body>${body}</body></html>`;
const csrf = (v: string) => `<input type="hidden" name="_csrf" value="${v}" />`;
export const signinPage = (note = "", title = "GARMIN Authentication Application") =>
  doc(title, `<form method="post">${csrf("CSRF-FIXTURE-1")}<input name="username"/><input name="password" type="password"/>${note}</form>`);
// Garmin's widget MFA page can share the sign-in page's title; the inline variables mark it.
export const mfaPage = (method: "totp" | "email" = "totp", sameTitle = false) =>
  doc(sameTitle ? "GARMIN Authentication Application" : "MFA Challenge (fixture)",
    `<script>var customerGuid = "GUID-FIXTURE-9f8e7d"; var mfaMethod = "${method}"; var locale = "en_US"; var clientId = "CLIENT-FIXTURE";</script>` +
    `<form method="post">${csrf("CSRF-FIXTURE-2")}<input name="mfa-code"/></form>`);
export const successPage = () => doc("Success", `<script>var response_url = "${ticketUrl}";</script>`);
export const challengePage = () => doc("Just a moment...", `<div id="cf-chl-fixture">Checking your browser</div>`);
export const lockedPage = () => doc("Account Locked", `<p>Your account ${USERNAME} is locked.</p>`);
