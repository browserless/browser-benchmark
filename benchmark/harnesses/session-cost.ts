// Prices browser-session time using Track 1's rate table; generic by providerName so future harnesses can reuse it.
import pricing from '../pricing.json' with { type: 'json' };
import { billableSeconds, resolveHourlyRate, type PricingEntry } from '../../shared/session-pricing.js';
import type { TaskResult } from '../../shared/results-schema.js';

export function computeBrowserSessionCostUsd(providerName: string, executionTimeS: number): number | undefined {
  const entry = (pricing as unknown as { providers: Record<string, PricingEntry> }).providers[providerName];
  if (!entry) return undefined;

  try {
    const hourlyRate = resolveHourlyRate(providerName, entry, entry.assumed_plan);
    // Each provider's billing increment, per-session minimum and creation fee come from pricing.json session_billing.
    return hourlyRate * (billableSeconds(entry, executionTimeS) / 3600) + (entry.session_billing?.per_session_usd ?? 0);
  } catch {
    return undefined;
  }
}

// A provider's own whole-task charge wins. Otherwise every component of a path is required: a partial sum would
// silently understate cost and overstate costEfficiency. A browser-time estimate alone (Anchor, Browserbase, Notte,
// whose model or AI-step charges aren't reported per run) leaves the total undefined.
export function computeTotalTaskCostUsd(
  result: TaskResult,
  llmInferenceCostUsd: number | undefined,
): number | undefined {
  if (result.providerTotalCostUsd !== undefined) return result.providerTotalCostUsd;
  if (result.browserSessionCostUsd === undefined) return undefined;
  if (llmInferenceCostUsd !== undefined) return result.browserSessionCostUsd + llmInferenceCostUsd;
  if (result.agentStepCostUsd !== undefined) return result.browserSessionCostUsd + result.agentStepCostUsd;
  return undefined;
}
