// Where getido-mcp keeps its files: one folder, in the user's own config directory. IDO_CONFIG_DIR wins
// (tests, and anyone who wants it elsewhere), then XDG_CONFIG_HOME, then the platform's usual place.
import { homedir } from "node:os";
import { join } from "node:path";

export interface PathEnv { env: Record<string, string | undefined>; platform: string; home: string }
export const realPathEnv = (): PathEnv => ({ env: process.env, platform: process.platform, home: homedir() });

export function configDir({ env, platform, home }: PathEnv = realPathEnv()): string {
  if (env.IDO_CONFIG_DIR) return env.IDO_CONFIG_DIR;
  if (platform === "win32") return join(env.APPDATA ?? join(home, "AppData", "Roaming"), "getido");
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "getido");
}

export const TOKENS_FILE = "tokens.json";
export const CACHE_FILE = "cache.json";
export const tokensPath = (dir: string): string => join(dir, TOKENS_FILE);
export const cachePath = (dir: string): string => join(dir, CACHE_FILE);
export const SYNC_LOCK_FILE = "sync.lock";
export const REFRESH_LOCK_FILE = "refresh.lock";
