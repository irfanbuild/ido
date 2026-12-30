// A fake browser window for the install tests: the user agents that matter, and the events the browser fires.
import type { InstallWindow, PromptEvent } from "../install.ts";

export const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
export const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
export const IPHONE_FIREFOX = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15";
export const IPHONE_EDGE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/131.0.2903.92 Mobile/15E148 Safari/605.1.15";
export const IPHONE_FACEBOOK = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0.0]";
export const IPHONE_GOOGLE_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1 GSA/330.0.0";
export const IPHONE_INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0.0 (iPhone14,5; iOS 18_1)";
export const IPHONE_LINE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.0.0";
export const IPHONE_TWITTER = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.0";
export const IPHONE_LINKEDIN = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 LinkedInApp/9.30";
export const IPAD_DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
export const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
export const MAC_SAFARI = IPAD_DESKTOP;
export const DESKTOP_FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";

export function fakeWindow(o: { ua?: string; platform?: string; touch?: number; standalone?: boolean; navStandalone?: boolean } = {}) {
  const handlers = new Map<string, ((e: never) => void)[]>();
  const win: InstallWindow = {
    addEventListener: (type, fn) => { handlers.set(type, [...(handlers.get(type) ?? []), fn]); },
    matchMedia: (q) => ({ matches: o.standalone === true && q === "(display-mode: standalone)" }),
    navigator: { userAgent: o.ua ?? ANDROID_CHROME, platform: o.platform ?? "Linux armv8l", maxTouchPoints: o.touch ?? 5, ...(o.navStandalone === undefined ? {} : { standalone: o.navStandalone }) },
  };
  const fire = (type: string, event: unknown = {}): void => { for (const h of handlers.get(type) ?? []) h(event as never); };
  return { win, fire, handlers };
}

export function promptEvent(outcome: "accepted" | "dismissed" = "accepted") {
  const event = { preventDefault: jest.fn(), prompt: jest.fn(async () => undefined), userChoice: Promise.resolve({ outcome }) };
  return event satisfies PromptEvent;
}


// A prompt whose answer the test gives later, to look at the page while the browser's prompt is up.
export function pendingPromptEvent() {
  let choose: (outcome: "accepted" | "dismissed") => void = () => undefined;
  const userChoice = new Promise<{ outcome: "accepted" | "dismissed" }>((resolve) => { choose = (outcome) => { resolve({ outcome }); }; });
  const event = { preventDefault: jest.fn(), prompt: jest.fn(async () => undefined), userChoice } satisfies PromptEvent;
  return { event, choose };
}
