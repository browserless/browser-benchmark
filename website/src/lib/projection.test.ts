import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PlanSessionCost } from './aggregate';
import { loadPricing, type ProviderPlan } from './loader';
import { cheapestPlanBill } from './projection';

const plan = (overrides: Partial<ProviderPlan>): ProviderPlan => ({
  name: 'Plan',
  monthlyUsd: 0,
  maxConcurrent: 100,
  custom: false,
  billedAnnually: false,
  hourlyRateUsd: null,
  prepaymentUsd: 0,
  includedUsageUsd: 0,
  includedTimeUsd: 0,
  includedAddOnUsd: 0,
  overageFactor: 1,
  ...overrides,
});
const cost = (usd: number, addOnUsd = 0): PlanSessionCost => ({ usd, addOnUsd });
const close = (actual: number | undefined, expected: number) =>
  assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-9, `${actual} !== ${expected}`);

describe('cheapestPlanBill', () => {
  it('charges only the fee while usage fits inside the allowance', () => {
    const bill = cheapestPlanBill([plan({ monthlyUsd: 25, includedUsageUsd: 25 })], { Plan: cost(0.00125) }, 10_000, 5);
    assert.equal(bill?.totalUsd, 25);
    assert.equal(bill?.overageUsd, 0);
  });

  it('bills usage beyond the allowance at the overage factor', () => {
    const bill = cheapestPlanBill(
      [plan({ monthlyUsd: 25, includedUsageUsd: 25, overageFactor: 1.6 })],
      { Plan: cost(0.00125) },
      100_000,
      5,
    );
    close(bill?.totalUsd, 25 + (125 - 25) * 1.6);
  });

  it('applies time-only and add-on-only allowances to their own usage', () => {
    // Browserbase-like: $12 of browser hours and $12 of proxy GB included, $0.01 of each per session.
    const p = plan({ monthlyUsd: 20, includedTimeUsd: 12, includedAddOnUsd: 12 });
    // $10 of time and $10 of proxy both fit their own allowances.
    assert.equal(cheapestPlanBill([p], { Plan: cost(0.02, 0.01) }, 1_000, 5)?.totalUsd, 20);
    // $20 of proxy: $8 beyond the proxy allowance, even though $2 of the browser-hour allowance is unused.
    close(cheapestPlanBill([p], { Plan: cost(0.03, 0.02) }, 1_000, 5)?.totalUsd, 20 + 8);
  });

  it('drops a hard-capped plan once the volume exceeds its allowance', () => {
    const plans = [
      plan({ name: 'Free', includedUsageUsd: 5, overageFactor: null }),
      plan({ name: 'Paid', monthlyUsd: 50, includedUsageUsd: 50 }),
    ];
    const costs = { Free: cost(0.001), Paid: cost(0.001) };
    assert.equal(cheapestPlanBill(plans, costs, 1_000, 5)?.plan.name, 'Free');
    assert.equal(cheapestPlanBill(plans, costs, 10_000, 5)?.plan.name, 'Paid');
  });

  it('moves to a bigger plan when its lower rates and allowance beat the entry plan at volume', () => {
    const plans = [
      plan({ name: 'Launch', monthlyUsd: 0 }),
      plan({ name: 'Scale', monthlyUsd: 250, includedUsageUsd: 100 }),
    ];
    const costs = { Launch: cost(0.015), Scale: cost(0.0095) };
    assert.equal(cheapestPlanBill(plans, costs, 10_000, 5)?.plan.name, 'Launch');
    assert.equal(cheapestPlanBill(plans, costs, 100_000, 5)?.plan.name, 'Scale');
  });

  it('never selects a plan whose total is not a finite number', () => {
    const plans = [plan({ name: 'Broken', overageFactor: Number.NaN }), plan({ name: 'Fine', monthlyUsd: 10 })];
    const bill = cheapestPlanBill(plans, { Broken: cost(0.01), Fine: cost(0.01) }, 1_000, 5);
    assert.equal(bill?.plan.name, 'Fine');
  });

  it('prices each session at least the minimum length, rounded the way the provider bills', () => {
    // A minute-billed provider at $0.12/hr: a 2-second measured session already bills a full minute.
    const minuteBilled = plan({ hourlyRateUsd: 0.12 });
    const billing = { increment_s: 60, minimum_s: 60 };
    const measured = cost(0.002);
    close(cheapestPlanBill([minuteBilled], { Plan: measured }, 1, 5, 60, billing)?.perSessionUsd, 0.002);
    // 90 seconds rounds up to two minutes.
    close(cheapestPlanBill([minuteBilled], { Plan: measured }, 1, 5, 90, billing)?.perSessionUsd, 0.004);
    // A per-second provider pays for exactly the minimum, plus its per-session fee, with add-ons unchanged.
    const perSecond = plan({ hourlyRateUsd: 0.05 });
    close(
      cheapestPlanBill([perSecond], { Plan: cost(0.0105, 0.0005) }, 1, 5, 60, { per_session_usd: 0.01 })?.perSessionUsd,
      0.0005 + (0.05 * 60) / 3600 + 0.01,
    );
  });

  it('keeps the measured cost when it already exceeds the minimum, or when no minimum is set', () => {
    const p = plan({ hourlyRateUsd: 0.1 });
    close(cheapestPlanBill([p], { Plan: cost(0.01) }, 1, 5, 60)?.perSessionUsd, 0.01);
    close(cheapestPlanBill([p], { Plan: cost(0.0001) }, 1, 5, 0)?.perSessionUsd, 0.0001);
  });

  it('counts an unlock prepayment spread over 12 months when usage would cost less', () => {
    // Browser Use-like: 250 concurrent unlocks after $1,000 paid to date; $4.96 of monthly usage.
    const tier = plan({ name: 'Tier', maxConcurrent: 250, prepaymentUsd: 1000 });
    const low = cheapestPlanBill([tier], { Tier: cost(0.000496) }, 10_000, 150);
    close(low?.totalUsd, 1000 / 12);
    assert.equal(low?.prepaymentBound, true);
    // $200 a month already covers $1,000 within a year, so nothing is added.
    const high = cheapestPlanBill([tier], { Tier: cost(0.02) }, 10_000, 150);
    close(high?.totalUsd, 200);
    assert.equal(high?.prepaymentBound, false);
  });

  it('skips plans below the concurrency or without a price for this cell', () => {
    const plans = [
      plan({ name: 'Small', maxConcurrent: 2 }),
      plan({ name: 'Unpriced' }),
      plan({ name: 'Custom', monthlyUsd: null }),
    ];
    assert.equal(cheapestPlanBill(plans, { Small: cost(0.001), Custom: cost(0.001) }, 1_000, 5), null);
  });
});

describe('loadPricing plan allowances', () => {
  const pricing = loadPricing()!;
  const find = (provider: string, name: string) => pricing.plans[provider].find((p) => p.name === name)!;

  it('prices Browserless on annual billing: annual fee and concurrency, units at the annual unit price', () => {
    const prototyping = find('browserless', 'Prototyping');
    assert.equal(prototyping.monthlyUsd, 25);
    assert.equal(prototyping.billedAnnually, true);
    assert.equal(prototyping.maxConcurrent, 10);
    close(prototyping.includedUsageUsd, 20_000 * (0.15 / 120));
    close(prototyping.overageFactor!, 0.002 / (0.15 / 120));
    assert.equal(find('browserless', 'Free').overageFactor, null);
    assert.equal(find('browserbase', 'Developer').billedAnnually, false);
  });

  it('keeps Browserbase browser-hour and proxy-GB allowances separate', () => {
    const developer = find('browserbase', 'Developer');
    assert.equal(developer.includedUsageUsd, 0);
    close(developer.includedTimeUsd, 100 * 0.12);
    close(developer.includedAddOnUsd, 1 * 12);
  });

  it('reads Browser Use concurrency tiers with the total that unlocks them', () => {
    assert.equal(find('browserusecloud', 'Pay as you go').prepaymentUsd, 0);
    assert.equal(find('browserusecloud', 'Pay as you go ($1,000+ paid)').prepaymentUsd, 1000);
    assert.equal(find('browserusecloud', 'Pay as you go ($1,000+ paid)').maxConcurrent, 250);
  });

  it('counts one-time credits as no monthly allowance', () => {
    assert.equal(find('notte', 'Free').includedUsageUsd, 0);
    assert.equal(find('steel', 'Launch').includedUsageUsd, 0);
    assert.equal(find('hyperbrowser', 'Free').includedUsageUsd, 0);
    assert.equal(find('hyperbrowser', 'Startup').includedUsageUsd, 30);
  });

  it('treats free tiers without a published overage as hard caps', () => {
    assert.equal(find('anchorbrowser', 'Free').overageFactor, null);
    assert.equal(find('browserbase', 'Free').overageFactor, null);
    assert.equal(find('anchorbrowser', 'Starter').includedUsageUsd, 50);
  });
});
