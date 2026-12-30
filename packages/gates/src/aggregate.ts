// Gate aggregation. GitHub treats a skipped job as a passing required check and a
// cancelled one as not-passing only by accident of timing. The `gates` job runs
// with `if: always()` and calls this: every needed job must be exactly "success".

export interface NeedResult {
  result?: string;
}

export interface Aggregate {
  ok: boolean;
  lines: string[];
}

export function aggregate(needs: Record<string, NeedResult> | null | undefined): Aggregate {
  const entries = Object.entries(needs ?? {});
  if (entries.length === 0) return { ok: false, lines: ["no jobs to aggregate: failing closed"] };
  let ok = true;
  const lines: string[] = [];
  for (const [name, n] of entries) {
    const result = n?.result ?? "missing";
    if (result !== "success") ok = false;
    lines.push(`${result === "success" ? "pass" : "FAIL"}  ${name}: ${result}`);
  }
  return { ok, lines };
}
