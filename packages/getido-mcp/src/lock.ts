// Lock files shared between processes of ONE machine (two assistants, a server and a terminal). A lock is a file
// made with O_EXCL holding its owner's pid and a random nonce. The nonce says whose it is: a release or a heartbeat
// acts only on a file that still holds ours.
//
// Who is alive decides, not how old the file is. A lock is stale only when its owner's pid is gone (kill(pid, 0)),
// or, as a backstop for a pid that was reused by another program, when it has not been touched for `staleMs`, a long
// bound (minutes) that a heartbeating owner is nowhere near. So a live owner's lock is never judged stale, which
// removes the races that an age rule has. Nothing is ever removed because a wait ran out.
//
// A stale lock is taken over under a per-lock takeover marker (O_EXCL, named after the stale lock's nonce): only the
// marker holder may delete it, only if a fresh look (one open handle, stat and read together) shows the same stale
// text, and only if the file at the path is still the very file that was looked at (same inode). A marker is
// reclaimed under the same rules: its writer must be dead, or it older than the bound.
//
// Limits, stated plainly: the pid check means something only among processes of one machine and one pid namespace
// (two containers sharing a folder cannot see each other's pids, so for them only the age backstop applies, and a
// network folder (NFS, SMB, a synced drive) does not give a reliable O_EXCL at all). Do not share the config
// folder across machines or containers. Between the last look and the unlink there is still a gap of microseconds; it
// can only matter if a live lock is first judged stale, which the rules above make require a dead owner.
import { createHash, randomBytes } from "node:crypto";
import { lstat, open, readdir, readFile, unlink, utimes } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { ensurePrivateDir } from "./files.ts";

// Test hooks: delays injected at the points where a race would hide. Unset in production.
export const hooks: { betweenStatAndRead?: () => Promise<void>; afterMarker?: () => Promise<void>; beforeUnlink?: () => Promise<void> } = {};

export interface Lock { release(): Promise<void> }
// staleMs: the long age bound, not a timeout to wait for.
export interface LockOptions { staleMs: number; heartbeatMs?: number }

interface Owner { pid: number; nonce: string }
function parse(text: string): Owner | null {
  try {
    const o = JSON.parse(text) as Partial<Owner>;
    return typeof o.pid === "number" && typeof o.nonce === "string" ? { pid: o.pid, nonce: o.nonce } : null;
  } catch { return null; }
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}

// Windows answers EPERM or EBUSY for a file that is open elsewhere or waiting to be deleted: busy, not broken.
const busy = (e: unknown): boolean => ["EPERM", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "");
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Removes a file, waiting a little (bounded) if it is busy. True: it is gone.
async function unlinkBusy(path: string): Promise<boolean> {
  for (let i = 0; i < 10; i++) {
    try { await unlink(path); return true; } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return true;
      if (!busy(e)) throw e;
      await sleep(20);
    }
  }
  return false;
}

interface Seen { text: string; ino: number; stale: boolean }

// One look at a lock file: age and text come from ONE open handle, never a stat and a read of the path (the file
// could be replaced between them). null: no such file.
async function judge(path: string, boundMs: number): Promise<Seen | null> {
  let fh;
  try { fh = await open(path, "r"); } catch { return null; }
  try {
    const st = await fh.stat();
    await hooks.betweenStatAndRead?.();
    const text = await fh.readFile("utf8");
    const owner = parse(text);
    const dead = owner !== null && Number.isInteger(owner.pid) && owner.pid > 0 && !alive(owner.pid);
    return { text, ino: st.ino, stale: dead || Date.now() - st.mtimeMs > boundMs };
  } catch {
    return null;
  } finally {
    await fh.close().catch(() => undefined);
  }
}

// Deletes `path` if it is still the file that was looked at (same inode). The gap between the check and the delete is
// microseconds and, for a lock judged stale, nobody else is allowed to be in it (see the takeover marker).
async function removeSeen(path: string, seen: Seen): Promise<boolean> {
  const now = await lstat(path).catch(() => null);
  if (now === null || now.ino !== seen.ino) return false;
  await hooks.beforeUnlink?.();
  return unlinkBusy(path);
}

// A takeover marker is reclaimed only if its writer is dead or it is older than the bound.
async function reclaimMarker(marker: string, boundMs: number): Promise<void> {
  const seen = await judge(marker, boundMs);
  if (seen?.stale) await removeSeen(marker, seen);
}

// Deletes the stale lock `path` if, under its takeover marker, it is still exactly the one judged stale (`staleText`).
// True: deleted. False: someone else is on it, or it is no longer that lock.
export async function takeOver(path: string, staleText: string, boundMs: number): Promise<boolean> {
  const key = parse(staleText)?.nonce ?? createHash("sha1").update(staleText).digest("hex").slice(0, 16);
  const marker = `${path}.takeover.${key}`;
  const mine = randomBytes(6).toString("hex");
  try {
    const h = await open(marker, "wx", 0o600);
    try { await h.writeFile(JSON.stringify({ pid: process.pid, nonce: mine })); } finally { await h.close(); }
  } catch (e) {
    if (busy(e)) return false;
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    await reclaimMarker(marker, boundMs); // a dead holder's marker goes; a live one's stays
    return false;
  }
  try {
    await hooks.afterMarker?.();
    const now = await judge(path, boundMs);
    if (now === null || !now.stale || now.text !== staleText) return false;
    return await removeSeen(path, now);
  } finally {
    const m = await judge(marker, Infinity);
    if (m !== null && parse(m.text)?.nonce === mine) await removeSeen(marker, m).catch(() => undefined);
  }
}

// Markers left by a takeover that was cut short: those whose lock is gone or replaced, and whose writer is dead or old.
async function sweepMarkers(path: string, boundMs: number): Promise<void> {
  const prefix = `${basename(path)}.takeover.`;
  const names = (await readdir(dirname(path)).catch(() => [] as string[])).filter((n) => n.startsWith(prefix));
  if (names.length === 0) return;
  const current = await judge(path, boundMs);
  const nonce = current ? parse(current.text)?.nonce : undefined;
  for (const name of names) {
    if (nonce !== undefined && name.slice(prefix.length) === nonce) continue; // its lock is still there
    await reclaimMarker(join(dirname(path), name), boundMs);
  }
}

// null when another live process holds it.
export async function tryLock(path: string, o: LockOptions): Promise<Lock | null> {
  await ensurePrivateDir(dirname(path));
  await sweepMarkers(path, o.staleMs);
  const nonce = randomBytes(8).toString("hex");
  const mine = JSON.stringify({ pid: process.pid, nonce });
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const handle = await open(path, "wx", 0o600);
      try { await handle.writeFile(mine); } catch (e) { await handle.close(); await unlinkBusy(path); throw e; }
      await handle.close();
    } catch (e) {
      if (busy(e)) { await sleep(20); continue; }
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const seen = await judge(path, o.staleMs);
      if (seen === null) continue; // gone meanwhile: try to make it
      if (!seen.stale) return null;
      if (!(await takeOver(path, seen.text, o.staleMs))) await sleep(5); // someone else is on it: look again
      continue;
    }
    let beat: ReturnType<typeof setInterval> | undefined;
    if (o.heartbeatMs) {
      beat = setInterval(() => {
        void readFile(path, "utf8").then((text) => { if (parse(text)?.nonce === nonce) { const t = new Date(); return utimes(path, t, t); } }).catch(() => undefined);
      }, o.heartbeatMs);
      beat.unref?.();
    }
    return {
      release: async () => {
        if (beat) clearInterval(beat);
        const seen = await judge(path, Infinity);
        if (seen !== null && parse(seen.text)?.nonce === nonce) await removeSeen(path, seen).catch(() => undefined);
      },
    };
  }
  return null;
}

// Waits for the lock, up to `waitMs`, then gives up with an error. It never removes a lock it does not own.
export async function lockWithWait(path: string, o: LockOptions & { waitMs: number; pollMs?: number }): Promise<Lock> {
  const until = Date.now() + o.waitMs;
  for (;;) {
    const lock = await tryLock(path, o);
    if (lock) return lock;
    if (Date.now() >= until) throw new Error("another process holds the lock");
    await sleep(o.pollMs ?? 40);
  }
}

export async function held(path: string, boundMs: number): Promise<boolean> {
  const seen = await judge(path, boundMs);
  return seen !== null && !seen.stale;
}
