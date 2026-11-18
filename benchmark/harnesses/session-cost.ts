// Prices browser-session time using Track 1's rate table; generic by providerName so future harnesses can reuse it.
import pricing from '../pricing.json' with { type: 'json' };
import { billableSeconds, resolveHourlyRate, type PricingEntry } from '../../shared/session-pricing.js';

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
