// Small file helpers: private files (mode 0600 in a 0700 folder), written whole through a temp file and a
// rename so a crash never leaves half a file.
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const posix = process.platform !== "win32" && typeof process.getuid === "function";

// Names getido itself puts in its folder: the two data files, the two locks, and the temp file of a save or the takeover marker
// of a lock that was cut short.
const OWN = /^(tokens\.json|cache\.json|sync\.lock|refresh\.lock)(\.\d+\.[0-9a-f]+\.tmp|\.takeover\.[0-9a-f]+)?$/;

// The folder exists and is private. A folder made here gets 0700. One that is already there (mkdir applies its mode
// only to new folders) is chmod-ed to 0700 only when it is ours AND holds nothing but getido's own files: a folder
// with other things in it (IDO_CONFIG_DIR pointed at a home or a projects folder) is never re-permissioned behind
// the user's back, it is refused with what to do. A folder that is someone else's and writable by others is refused
// too: they could swap or read what is written into it. On Windows permissions follow the user profile.
export async function ensurePrivateDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (!posix) return;
  const s = await stat(dir);
  const open = (s.mode & 0o077) !== 0;
  if (s.uid === process.getuid!()) {
    if (!open) return;
    if ((await readdir(dir)).every((name) => OWN.test(name))) await chmod(dir, 0o700);
    else throw new Error(`${dir} can be read by other users and holds other files, so iDo will not change its permissions. Use a folder of its own: set IDO_CONFIG_DIR to a new one.`);
  } else if ((s.mode & 0o022) !== 0) {
    throw new Error(`${dir} belongs to another user and others can write to it. Set IDO_CONFIG_DIR to a folder of your own.`);
  }
}

// `tempName` is for tests only.
export async function writePrivate(path: string, text: string, tempName?: string): Promise<void> {
  await ensurePrivateDir(dirname(path));
  // "wx" fails if the name exists, a planted symlink included, so it is never followed.
  const temp = tempName ?? `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(temp, text, { mode: 0o600, flag: "wx" });
    await chmod(temp, 0o600);
    await rename(temp, path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") await rm(temp, { force: true });
    throw e;
  }
}

export async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null; // missing or unreadable: the same as nothing saved
  }
}

export const removeFile = (path: string): Promise<void> => rm(path, { force: true });
