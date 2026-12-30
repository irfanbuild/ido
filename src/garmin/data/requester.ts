// The only way data code talks to Garmin: authedFetch, one request at a time, with a gap between
// starts, and a capped backoff on 429. Time is injected so tests run on a fake clock.
export const MAX_CONCURRENCY = 1;
export const MIN_REQUEST_GAP_MS = 500;
export const MAX_TRIES = 3;
export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_CAP_MS = 60_000;
export const RETRY_AFTER_CAP_MS = 300_000;

export interface Clock { now(): number; sleep(ms: number): Promise<void> }
export const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)) };

export class GarminHttpError extends Error {
  readonly status: number;
  constructor(status: number) { super(`Garmin answered HTTP ${status}.`); this.name = "GarminHttpError"; this.status = status; }
}
export class TooManyRequests extends Error {
  constructor() { super("Garmin kept answering 429. Stopped after 3 tries."); this.name = "TooManyRequests"; }
}

export interface Requester { get(path: string): Promise<unknown>; readonly requests: number }

export function createRequester(authedFetch: (path: string) => Promise<Response>, clock: Clock = realClock): Requester {
  let active = 0;
  let last = -Infinity;
  let requests = 0;
  const waiting: (() => void)[] = [];
  async function acquire(): Promise<void> {
    if (active < MAX_CONCURRENCY) { active++; return; }
    await new Promise<void>((r) => waiting.push(r)); // the slot is handed over, `active` stays
  }
  const release = (): void => { const next = waiting.shift(); if (next) next(); else active--; };

  // One request: waits its turn and the gap, then counts and sends.
  async function paced(path: string): Promise<Response> {
    await acquire();
    try {
      const wait = last + MIN_REQUEST_GAP_MS - clock.now();
      if (wait > 0) await clock.sleep(wait);
      last = clock.now();
      requests++;
      return await authedFetch(path);
    } finally { release(); }
  }
  function delay(res: Response, attempt: number): number {
    const ra = Number(res.headers.get("retry-after"));
    if (Number.isFinite(ra) && ra > 0) return Math.min(ra * 1000, RETRY_AFTER_CAP_MS);
    return Math.min(BACKOFF_BASE_MS * 2 ** (attempt - 1), BACKOFF_CAP_MS);
  }
  return {
    get requests() { return requests; },
    async get(path) {
      for (let attempt = 1; ; attempt++) {
        const res = await paced(path);
        if (res.status === 429 || res.status === 427) {
          if (attempt >= MAX_TRIES) throw new TooManyRequests();
          await clock.sleep(delay(res, attempt));
          continue;
        }
        if (res.status === 204 || res.status === 404) return null;
        if (!res.ok) throw new GarminHttpError(res.status);
        return res.json();
      }
    },
  };
}
