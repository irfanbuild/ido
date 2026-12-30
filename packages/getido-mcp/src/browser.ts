// Opens a page in the user's browser. The address is always this program's own loopback URL.
import { spawn } from "node:child_process";

export function openBrowser(url: string, platform: string = process.platform): void {
  const [cmd, args]: [string, string[]] = platform === "darwin" ? ["open", [url]] : platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true });
    child.on("error", () => undefined); // no browser to open: the address was printed
    child.unref();
  } catch {
    // the address was printed
  }
}
