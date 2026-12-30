import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileTokenStore } from "../fileTokenStore.ts";

const tokens = {
  accessToken: "AT", refreshToken: "RT", expiresAt: 1, clientId: "CID", displayName: "Test User",
};

describe("FileTokenStore", () => {
  it("round trips with mode 600 and clears", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "ido-")), "sub", "tokens.json");
    const s = new FileTokenStore(file);
    expect(await s.get()).toBeNull();
    await s.set(tokens);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await s.get()).toEqual(tokens);
    await s.clear();
    expect(await s.get()).toBeNull();
  });
});

describe("FileTokenStore with an old or broken file", () => {
  it("reads tokens from an older module version as not signed in", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    const dir = await mkdtemp(join(tmpdir(), "ido-"));
    const file = join(dir, "tokens.json");
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify({ oauth1Token: "OT", oauth1Secret: "OS", accessToken: "AT", refreshToken: "RT", expiresAt: 1, displayName: "x", consumerKey: "CK", consumerSecret: "CS" }));
    expect(await new FileTokenStore(file).get()).toBeNull();
    await writeFile(file, "not json");
    expect(await new FileTokenStore(file).get()).toBeNull();
  });
});
