export interface CookieJar {
  prepare(url: string, init: RequestInit): RequestInit;
  absorb(url: string, res: Response): void;
  clear(): void;
}

// React Native keeps SSO cookies in a native jar the code cannot read: do nothing, ask it to send them.
export class PlatformCookieJar implements CookieJar {
  prepare(_url: string, init: RequestInit): RequestInit { return { ...init, credentials: "include" }; }
  absorb(): void {}
  clear(): void {}
}

// Pure JS, for runtimes that expose headers.getSetCookie() (the Node dev script).
export class ManualCookieJar implements CookieJar {
  private cookies = new Map<string, string>();
  prepare(_url: string, init: RequestInit): RequestInit {
    const headers = new Headers(init.headers);
    if (this.cookies.size > 0) headers.set("Cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    return { ...init, headers };
  }
  absorb(_url: string, res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const i = pair.indexOf("=");
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }
  clear(): void { this.cookies.clear(); }
}
