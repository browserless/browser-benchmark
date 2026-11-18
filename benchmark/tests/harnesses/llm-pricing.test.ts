// Tests llm-pricing.ts's intro-vs-standard rate cutover and cache-token pricing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLlmCostUsd } from '../../harnesses/llm-pricing.js';

test('computeLlmCostUsd uses the $2/$10 introductory rate before the cutoff', () => {
  const cost = computeLlmCostUsd(1_000_000, 1_000_000, 0, 0, new Date('2026-07-28T00:00:00Z'));
  assert.equal(cost, 2 + 10);
});

test('computeLlmCostUsd uses the $3/$15 standard rate after the cutoff', () => {
  const cost = computeLlmCostUsd(1_000_000, 1_000_000, 0, 0, new Date('2026-09-01T00:00:00Z'));
  assert.equal(cost, 3 + 15);
});

test('computeLlmCostUsd scales linearly with token counts', () => {
  const cost = computeLlmCostUsd(500_000, 0, 0, 0, new Date('2026-07-28T00:00:00Z'));
  assert.equal(cost, 1);
});

test('computeLlmCostUsd prices cache writes at 1.25x the input rate', () => {
  const cost = computeLlmCostUsd(0, 0, 1_000_000, 0, new Date('2026-07-28T00:00:00Z'));
  assert.equal(cost, 2 * 1.25);
});

test('computeLlmCostUsd prices cache reads at 0.1x the input rate', () => {
  const cost = computeLlmCostUsd(0, 0, 0, 1_000_000, new Date('2026-07-28T00:00:00Z'));
  assert.equal(cost, 2 * 0.1);
});

test('computeLlmCostUsd defaults cache token args to 0 when omitted', () => {
  const cost = computeLlmCostUsd(1_000_000, 0, undefined, undefined, new Date('2026-07-28T00:00:00Z'));
  assert.equal(cost, 2);
});
