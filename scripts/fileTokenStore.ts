import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { asTokens, type TokenStore, type Tokens } from "../src/garmin/auth/index.ts";

export const defaultTokenFile = (): string => join(homedir(), ".ido-dev", "tokens.json");

// Dev script only: tokens in one JSON file, mode 600, in a folder outside the repo.
export class FileTokenStore implements TokenStore {
  private path: string;
  constructor(path: string = defaultTokenFile()) { this.path = path; }
  async get(): Promise<Tokens | null> {
    try {
      return asTokens(JSON.parse(await readFile(this.path, "utf8")));
    } catch {
      return null;
    }
  }
  async set(tokens: Tokens): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    await writeFile(this.path, JSON.stringify(tokens), { mode: 0o600 });
    await chmod(this.path, 0o600);
  }
  async clear(): Promise<void> {
    await rm(this.path, { force: true });
  }
}
