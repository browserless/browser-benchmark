import { billableSeconds, type PricingEntry, type SessionBilling } from '../../../shared/session-pricing';
import type { PlanSessionCost } from './aggregate';
import type { ProviderPlan } from './loader';

/**
 * Months a required prepayment is spread over: the same one-year horizon as annual billing. Credits bought to
 * unlock a tier are usage, so only the part a year of usage wouldn't already cover adds to the monthly total.
 */
export const PREPAYMENT_MONTHS = 12;

/** One plan's monthly bill for a projected volume. */
export interface PlanBill {
  plan: ProviderPlan;
  perSessionUsd: number;
  /** Usage at the plan's own rates, before the allowance. */
  usageUsd: number;
  /** What the plan charges beyond its fee: usage past the allowance, at its overage rate. */
  overageUsd: number;
  /** True when the unlock prepayment, spread over PREPAYMENT_MONTHS, exceeds what usage would cost. */
  prepaymentBound: boolean;
  totalUsd: number;
}

/**
 * The cheapest published plan that covers both the concurrency and the volume. A plan's fee pays for its
 * included usage, so only usage beyond the allowance is added, at the plan's overage rate. Allowances that
 * cover one kind of usage (browser hours, proxy GB) apply only to it; a general allowance covers what's left.
 * A plan with no published overage is a hard cap and drops out once the volume exceeds its allowance. Null
 * when no plan with a published price qualifies.
 *
 * A plan whose concurrency unlocks only after a total has been paid (`prepaymentUsd`) costs at least that
 * prepayment spread over PREPAYMENT_MONTHS a month.
 *
 * `minSessionS` models workloads longer than the benchmark's page loads: each session's browser time is
 * priced at least that long, rounded the way the provider bills (`billing`), at the plan's hourly rate.
 * Proxy and CAPTCHA add-ons stay as measured.
 */
export function cheapestPlanBill(
  plans: ProviderPlan[],
  costPerSessionByPlanUsd: Record<string, PlanSessionCost>,
  sessions: number,
  concurrent: number,
  minSessionS = 0,
  billing: SessionBilling | null = null,
): PlanBill | null {
  let best: PlanBill | null = null;
  for (const plan of plans) {
    const cost = costPerSessionByPlanUsd[plan.name];
    if (plan.monthlyUsd == null || plan.maxConcurrent == null || plan.maxConcurrent < concurrent) continue;
    if (cost == null) continue;
    const perSessionUsd =
      cost.addOnUsd +
      Math.max(
        cost.usd - cost.addOnUsd,
        minimumTimeUsd(cost.hourlyRateUsd ?? plan.hourlyRateUsd, minSessionS, billing),
      );
    const usageUsd = perSessionUsd * sessions;
    const addOnUsd = cost.addOnUsd * sessions;
    const timeBeyond = Math.max(0, usageUsd - addOnUsd - plan.includedTimeUsd);
    const addOnBeyond = Math.max(0, addOnUsd - plan.includedAddOnUsd);
    const beyond = Math.max(0, timeBeyond + addOnBeyond - plan.includedUsageUsd);
    if (beyond > 0 && plan.overageFactor == null) continue;
    const overageUsd = beyond * (plan.overageFactor ?? 1);
    const billedUsd = plan.monthlyUsd + overageUsd;
    const prepaymentMonthlyUsd = plan.monthlyUsd + plan.prepaymentUsd / PREPAYMENT_MONTHS;
    const prepaymentBound = prepaymentMonthlyUsd > billedUsd;
    const totalUsd = Math.max(billedUsd, prepaymentMonthlyUsd);
    // A malformed rate must never win the comparison (NaN fails every < test once it's selected).
    if (!Number.isFinite(totalUsd)) continue;
    if (!best || totalUsd < best.totalUsd)
      best = { plan, perSessionUsd, usageUsd, overageUsd, prepaymentBound, totalUsd };
  }
  return best;
}

/**
 * Browser-time cost of one session lasting `seconds` at `hourlyRateUsd`, after the provider's rounding and
 * fees. The rate comes from the run's own pricing where known, so it matches how the run's browsers ran.
 */
function minimumTimeUsd(hourlyRateUsd: number | null, seconds: number, billing: SessionBilling | null): number {
  if (seconds <= 0 || hourlyRateUsd == null) return 0;
  const billed = billableSeconds({ session_billing: billing ?? undefined } as PricingEntry, seconds);
  return (hourlyRateUsd * billed) / 3600 + (billing?.per_session_usd ?? 0);
}
