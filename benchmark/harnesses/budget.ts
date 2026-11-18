// Pre-flight projection of a Track 2 run's consumption against each provider's published monthly allocation.
// Only countable units (agent runs/actions) are projected, never metered dollar spend, which depends on
// per-task duration this can't know beforehand. Unpublished per-trial costs are reported unquantifiable, not fabricated.
import pricing from '../pricing.json' with { type: 'json' };
import { MAX_AGENT_STEPS } from './_shared.js';

export type BudgetVerdict = 'ok' | 'over' | 'unquantifiable' | 'no-allocation';

interface Track2Allocation {
  unit: string;
  units_per_task_trial: number | null;
  units_per_task_trial_upper_bound_source?: string;
  included_monthly?: Record<string, number>;
  overage?: string;
  note?: string;
}

export interface HarnessBudget {
  harness: string;
  provider: string;
  verdict: BudgetVerdict;
  unit?: string;
  assumedPlan?: string;
  includedMonthly?: number;
  projectedUnits?: number;
  // True when projectedUnits is a worst-case ceiling (bounded by MAX_AGENT_STEPS), not an exact count.
  projectionIsUpperBound?: boolean;
  overage?: string;
  note?: string;
}

interface ProviderEntry {
  assumed_plan?: string;
  track2_allocation?: Track2Allocation;
}

export function projectHarnessBudget(
  harness: { name: string; pricingProvider: string },
  taskCount: number,
  trialsPerTask: number,
  maxAgentSteps = MAX_AGENT_STEPS,
): HarnessBudget {
  const entry = (pricing as unknown as { providers: Record<string, ProviderEntry> }).providers[harness.pricingProvider];
  const allocation = entry?.track2_allocation;
  const base = { harness: harness.name, provider: harness.pricingProvider };

  if (!allocation) return { ...base, verdict: 'no-allocation' };

  const assumedPlan = entry.assumed_plan;
  const includedMonthly = assumedPlan ? allocation.included_monthly?.[assumedPlan] : undefined;
  const common = {
    ...base,
    unit: allocation.unit,
    assumedPlan,
    includedMonthly,
    overage: allocation.overage,
    note: allocation.note,
  };

  const trials = taskCount * trialsPerTask;
  const perTrial = allocation.units_per_task_trial;
  const isUpperBound = perTrial === null && allocation.units_per_task_trial_upper_bound_source === 'MAX_AGENT_STEPS';

  // No published per-trial rate and no defensible ceiling — the only honest answer is "unknown".
  if (perTrial === null && !isUpperBound) return { ...common, verdict: 'unquantifiable' };

  const projectedUnits = trials * (perTrial ?? maxAgentSteps);
  if (includedMonthly === undefined) {
    return { ...common, verdict: 'unquantifiable', projectedUnits, projectionIsUpperBound: isUpperBound };
  }

  return {
    ...common,
    verdict: projectedUnits > includedMonthly ? 'over' : 'ok',
    projectedUnits,
    projectionIsUpperBound: isUpperBound,
  };
}

export function projectTrack2Budget(
  harnesses: Array<{ name: string; pricingProvider: string }>,
  taskCount: number,
  trialsPerTask: number,
  maxAgentSteps = MAX_AGENT_STEPS,
): HarnessBudget[] {
  return harnesses.map((h) => projectHarnessBudget(h, taskCount, trialsPerTask, maxAgentSteps));
}

export function formatBudgetLine(b: HarnessBudget): string {
  switch (b.verdict) {
    case 'no-allocation':
      return `  ok            ${b.harness} — no published monthly allocation to breach`;
    case 'unquantifiable':
      return `  UNQUANTIFIABLE ${b.harness} — ${b.unit ?? 'usage'} per task is not published; cannot project (${b.provider})`;
    case 'ok':
      return `  ok            ${b.harness} — ${b.projectionIsUpperBound ? 'up to ' : ''}${b.projectedUnits} of ${b.includedMonthly} ${b.unit}/mo on ${b.assumedPlan}`;
    case 'over':
      return `  OVER          ${b.harness} — ${b.projectionIsUpperBound ? 'up to ' : ''}${b.projectedUnits} ${b.unit} vs ${b.includedMonthly}/mo on ${b.assumedPlan} (overage: ${b.overage ?? 'unknown'})`;
  }
}
