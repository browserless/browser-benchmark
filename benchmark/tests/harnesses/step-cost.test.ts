// Tests step-cost.ts's flat per-step billing lookup; no harness currently bills against it, but the function stays covered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAgentStepCostUsd } from '../../harnesses/step-cost.js';

test('computeAgentStepCostUsd prices a named rate at its numeric value', () => {
  const cost = computeAgentStepCostUsd('hyperbrowser', 'hyperagent_usd_per_step', 5);
  assert.ok(Math.abs(cost! - 0.1) < 1e-9);
});

test('computeAgentStepCostUsd returns undefined when stepsTaken is undefined', () => {
  assert.equal(computeAgentStepCostUsd('hyperbrowser', 'hyperagent_usd_per_step', undefined), undefined);
});

test('computeAgentStepCostUsd reads exactly the named rate, not any other per-step field on the same provider', () => {
  // hyperbrowser has 2 per-step rates for 2 product surfaces; the wrong key must not fall back to the other
  const cost = computeAgentStepCostUsd('hyperbrowser', 'browser_use_via_hyperbrowser_usd_per_step', 5);
  assert.ok(Math.abs(cost! - 0.1) < 1e-9);
});

test('computeAgentStepCostUsd returns undefined for a rate key that is a range, not a point value', () => {
  // anchorbrowser's per-step price is a range (array), not a flat number; must not guess a point value from it
  assert.equal(computeAgentStepCostUsd('anchorbrowser', 'ai_steps_usd_per_step', 5), undefined);
});

test('computeAgentStepCostUsd returns undefined for a provider not in pricing.json', () => {
  assert.equal(computeAgentStepCostUsd('not-a-real-provider', 'hyperagent_usd_per_step', 5), undefined);
});

test('computeAgentStepCostUsd scales linearly with stepsTaken', () => {
  const fiveSteps = computeAgentStepCostUsd('hyperbrowser', 'hyperagent_usd_per_step', 5);
  const tenSteps = computeAgentStepCostUsd('hyperbrowser', 'hyperagent_usd_per_step', 10);
  assert.equal(tenSteps, fiveSteps! * 2);
});

test('computeAgentStepCostUsd treats zero steps as a real zero cost, not undefined', () => {
  assert.equal(computeAgentStepCostUsd('hyperbrowser', 'hyperagent_usd_per_step', 0), 0);
});
