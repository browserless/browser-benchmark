// Prices flat per-step vendor billing, additive with the hourly session rate. Not currently called:
// Anchor Browser's effective rate is a range, not a defensible point estimate; Hyperbrowser's rate
// is orphaned since hyperagent.ts was dropped.
import pricing from '../pricing.json' with { type: 'json' };

// rateKey selects which track2_bonus field to read — a provider can have multiple per-step rates for
// different product surfaces under one account.
export function computeAgentStepCostUsd(
  providerName: string,
  rateKey: string,
  stepsTaken: number | undefined,
): number | undefined {
  if (stepsTaken === undefined) return undefined;
  const entry = (pricing as unknown as { providers: Record<string, { track2_bonus?: Record<string, unknown> }> })
    .providers[providerName];
  const perStep = entry?.track2_bonus?.[rateKey];
  if (typeof perStep !== 'number') return undefined;
  return stepsTaken * perStep;
}
