import { fakeClock, json } from "../__fixtures__/fakeGarmin.ts";
import { createRequester, GarminHttpError, MIN_REQUEST_GAP_MS } from "../requester.ts";

describe("requester", () => {
  it("never overlaps requests or starts two closer than the gap, even when called together", async () => {
    const clock = fakeClock(1000);
    let inFlight = 0, max = 0;
    const starts: number[] = [];
    const req = createRequester(async () => { starts.push(clock.now()); max = Math.max(max, ++inFlight); await Promise.resolve(); inFlight--; return json({}); }, clock);
    await Promise.all([1, 2, 3, 4, 5].map((i) => req.get(`/x/${i}`)));
    expect(max).toBe(1);
    expect(req.requests).toBe(5);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(MIN_REQUEST_GAP_MS);
  });
  it("treats 204 and 404 as no data and other errors as failures", async () => {
    const statuses = [204, 404, 500];
    const req = createRequester(async () => new Response(null, { status: statuses.shift()! }), fakeClock(0));
    expect(await req.get("/a")).toBeNull();
    expect(await req.get("/b")).toBeNull();
    await expect(req.get("/c")).rejects.toBeInstanceOf(GarminHttpError);
  });
});
