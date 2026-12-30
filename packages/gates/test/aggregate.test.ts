import { describe, expect, it } from "vitest";
import { aggregate } from "../src/aggregate.ts";

describe("aggregate", () => {
  it("passes only when every job succeeded", () => {
    expect(aggregate({ a: { result: "success" }, b: { result: "success" } }).ok).toBe(true);
  });
  it("skipped is a failure", () => {
    const r = aggregate({ a: { result: "success" }, b: { result: "skipped" } });
    expect(r.ok).toBe(false);
    expect(r.lines.join()).toContain("FAIL  b: skipped");
  });
  it("cancelled is a failure", () => {
    expect(aggregate({ a: { result: "cancelled" } }).ok).toBe(false);
  });
  it("failure is a failure", () => {
    expect(aggregate({ a: { result: "failure" } }).ok).toBe(false);
  });
  it("missing result and empty input fail closed", () => {
    expect(aggregate({ a: {} }).ok).toBe(false);
    expect(aggregate({}).ok).toBe(false);
    expect(aggregate(null).ok).toBe(false);
  });
});
