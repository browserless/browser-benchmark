// Guards pricing.json <-> provider-adapter drift: an assumed_plan absent from its own plans[], or maxConcurrent not matching assumed_plan's ceiling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { providers } from '../providers/index.js';
import pricing from '../pricing.json' with { type: 'json' };

interface Plan {
  name: string;
  max_concurrent?: number | string;
}
const entries = (pricing as unknown as { providers: Record<string, { assumed_plan?: string; plans?: Plan[] }> })
  .providers;

test('every assumed_plan names a plan that actually exists in that provider plans[]', () => {
  for (const [name, entry] of Object.entries(entries)) {
    if (!entry.plans?.length || entry.assumed_plan === undefined) continue;
    const names = entry.plans.map((p) => p.name);
    assert.ok(
      names.includes(entry.assumed_plan),
      `${name}: assumed_plan "${entry.assumed_plan}" is not one of its plans (${names.join(' | ')}) — a ` +
        'by-name rate/allowance lookup against it would resolve to undefined',
    );
  }
});

test('every browser_type, where set, names a numeric rate in that provider rate_usd_per_hour', () => {
  for (const [name, entry] of Object.entries(entries)) {
    const { browser_type: browserType, rate_usd_per_hour: rates } = entry as {
      browser_type?: string;
      rate_usd_per_hour?: unknown;
    };
    if (browserType === undefined) continue;
    const rate = (rates as Record<string, unknown> | undefined)?.[browserType];
    assert.equal(typeof rate, 'number', `${name}: browser_type "${browserType}" has no numeric rate_usd_per_hour`);
    for (const past of (entry as { browser_type_history?: { before: string; browser_type: string }[] })
      .browser_type_history ?? []) {
      assert.ok(!Number.isNaN(Date.parse(past.before)), `${name}: browser_type_history "before" is not a timestamp`);
      assert.equal(
        typeof (rates as Record<string, unknown>)[past.browser_type],
        'number',
        `${name}: historical browser_type "${past.browser_type}" has no numeric rate_usd_per_hour`,
      );
    }
  }
});

test('every assumed_plan_at_scale, where set, also names a real plan', () => {
  for (const [name, entry] of Object.entries(entries)) {
    const atScale = (entry as { assumed_plan_at_scale?: string }).assumed_plan_at_scale;
    if (!atScale || !entry.plans?.length) continue;
    const names = entry.plans.map((p) => p.name);
    assert.ok(names.includes(atScale), `${name}: assumed_plan_at_scale "${atScale}" is not one of its plans`);
  }
});

test("Provider.maxConcurrent matches its assumed_plan's ceiling, so no concurrency cell is wrongly skipped", () => {
  for (const provider of providers) {
    if (provider.maxConcurrent === undefined) continue;
    const entry = entries[provider.name];
    const plan = entry?.plans?.find((p) => p.name === entry.assumed_plan);
    if (typeof plan?.max_concurrent !== 'number') continue;
    assert.equal(
      provider.maxConcurrent,
      plan.max_concurrent,
      `${provider.name}: adapter says maxConcurrent=${provider.maxConcurrent} but pricing.json's ` +
        `assumed_plan "${entry.assumed_plan}" allows ${plan.max_concurrent}. A too-low value silently ` +
        'under-runs the provider; a too-high one inflates failureRate.',
    );
  }
});

test('a provider that declares no maxConcurrent has no numeric ceiling on its assumed_plan to declare', () => {
  // omitted maxConcurrent runs every concurrency level, so omitting it while the plan caps concurrency is the same bug in reverse
  for (const provider of providers) {
    if (provider.maxConcurrent !== undefined) continue;
    const entry = entries[provider.name];
    const plan = entry?.plans?.find((p) => p.name === entry.assumed_plan);
    if (typeof plan?.max_concurrent !== 'number') continue;
    assert.ok(
      plan.max_concurrent >= 5,
      `${provider.name}: declares no maxConcurrent, but its assumed_plan "${entry.assumed_plan}" caps ` +
        `concurrency at ${plan.max_concurrent}, below Track 1's concurrency: 5 cell — that cell will fail ` +
        'and inflate failureRate instead of being skipped.',
    );
  }
});
