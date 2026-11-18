// Pure aggregation helpers for Track 2 trial results — the numbers most likely to be disputed, so they get direct tests.
export interface ScorableTrial {
  success: boolean;
  judgeError?: string;
}

// Excluded from the denominator entirely: a judge outage must never read as "the harness got every task wrong".
export function computeSuccessStats(trials: ScorableTrial[]): {
  successRate: number | undefined;
  judgeErrorRate: number;
} {
  if (trials.length === 0) return { successRate: undefined, judgeErrorRate: 0 };
  const scored = trials.filter((t) => !t.judgeError);
  const successRate = scored.length ? scored.filter((t) => t.success).length / scored.length : undefined;
  return { successRate, judgeErrorRate: (trials.length - scored.length) / trials.length };
}

export function percentile(valuesS: number[], p: number): number {
  const sorted = [...valuesS].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

export function mean(values: number[]): number | undefined {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : undefined;
}

// A trial with a wall-clock measurement, scorable so timing can be restricted to judged successes.
export interface TimedTrial extends ScorableTrial {
  executionTimeS: number;
}

// Timing stats cover judged successes only. A harness blocked or erroring out reports its failure fast —
// provider errors often return faster than completed work, so pooling failures in would make the
// least-capable harness read as the quickest. No signal is lost: successRate, judgeErrorRate, and
// timeoutRate carry the failure side separately.
export function successExecutionTimes(trials: TimedTrial[]): number[] {
  return trials.filter((t) => !t.judgeError && t.success).map((t) => t.executionTimeS);
}

export interface CostedTrial extends TimedTrial {
  errorType: string;
  llmInferenceCostUsd?: number;
  totalTaskCostUsd?: number;
}

export interface HarnessStats {
  successRate: number | undefined;
  judgeErrorRate: number;
  avgExecutionTimeS: number | undefined;
  p95ExecutionTimeS: number | undefined;
  timeoutRate: number | undefined;
  costCoverageRate: number;
  avgLlmInferenceCostUsd: number | undefined;
  avgTotalTaskCostUsd: number | undefined;
  costPerSuccessfulTaskUsd: number | undefined;
  costEfficiency: number | undefined;
}

export function computeHarnessStats(trials: CostedTrial[]): HarnessStats {
  const { successRate, judgeErrorRate } = computeSuccessStats(trials);
  const scoredSuccessCount = trials.filter((t) => !t.judgeError && t.success).length;
  const scoredCount = trials.filter((t) => !t.judgeError).length;
  const timeoutCount = trials.filter((t) => t.errorType === 'timeout').length;
  const executionTimes = successExecutionTimes(trials);
  const llmCosts = trials.map((t) => t.llmInferenceCostUsd).filter((c): c is number => c !== undefined);
  const totalCosts = trials.map((t) => t.totalTaskCostUsd).filter((c): c is number => c !== undefined);
  const costCoverageRate = trials.length ? totalCosts.length / trials.length : 0;
  const hasCompleteCostCoverage = trials.length > 0 && totalCosts.length === trials.length;

  // Total spend across all trials (successes AND failures) divided by successes — not mean cost of
  // successful trials only, which would silently discard every failed attempt's cost.
  const totalSpendUsd = totalCosts.reduce((sum, c) => sum + c, 0);
  const costPerSuccessfulTaskUsd =
    scoredSuccessCount && hasCompleteCostCoverage ? totalSpendUsd / scoredSuccessCount : undefined;

  return {
    successRate,
    judgeErrorRate,
    avgExecutionTimeS: mean(executionTimes),
    p95ExecutionTimeS: executionTimes.length ? percentile(executionTimes, 95) : undefined,
    timeoutRate: trials.length ? timeoutCount / trials.length : undefined,
    costCoverageRate,
    avgLlmInferenceCostUsd: mean(llmCosts),
    avgTotalTaskCostUsd: hasCompleteCostCoverage ? mean(totalCosts) : undefined,
    costPerSuccessfulTaskUsd,
    costEfficiency:
      scoredCount && costPerSuccessfulTaskUsd !== undefined
        ? scoredSuccessCount / scoredCount / costPerSuccessfulTaskUsd
        : undefined,
  };
}

export interface ShapeStats<S extends string> {
  shape: S;
  trials: number;
  successRate: number | undefined;
  judgeErrorRate: number;
}

export function computeShapeRows<T extends ScorableTrial, S extends string>(
  trials: T[],
  shapeOf: (trial: T) => S,
  // readonly: lets callers pass TASK_SHAPES's `as const` tuple directly without copying.
  shapes: readonly S[],
): ShapeStats<S>[] {
  const rows: ShapeStats<S>[] = [];
  for (const shape of shapes) {
    const shapeTrials = trials.filter((t) => shapeOf(t) === shape);
    if (shapeTrials.length === 0) continue;
    const stats = computeSuccessStats(shapeTrials);
    rows.push({
      shape,
      trials: shapeTrials.length,
      successRate: stats.successRate,
      judgeErrorRate: stats.judgeErrorRate,
    });
  }
  return rows;
}
