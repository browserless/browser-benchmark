// Tests session-cost.ts's browser-session cost lookup, including Kernel's browser-type rate key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBrowserSessionCostUsd } from '../../harnesses/session-cost.js';

test('computeBrowserSessionCostUsd prices kernel at the headless rate its adapter now runs at', () => {
  // kernel's rate_usd_per_hour is keyed by browser type; pricing.json's browser_type picks headless
  const cost = computeBrowserSessionCostUsd('kernel', 3600); // exactly 1 hour
  assert.equal(cost, 0.06);
});

test('computeBrowserSessionCostUsd returns undefined for a provider not in pricing.json', () => {
  const cost = computeBrowserSessionCostUsd('not-a-real-provider', 60);
  assert.equal(cost, undefined);
});

test('computeBrowserSessionCostUsd scales linearly with executionTimeS', () => {
  // steel has no per-session fee, so whole-minute durations scale exactly linearly
  const oneHour = computeBrowserSessionCostUsd('steel', 3600);
  const twoHours = computeBrowserSessionCostUsd('steel', 7200);
  assert.ok(oneHour !== undefined && twoHours !== undefined);
  assert.equal(twoHours, oneHour! * 2);
});

test('computeBrowserSessionCostUsd rounds Browserless sessions up to 30-second billing units', () => {
  const oneSecond = computeBrowserSessionCostUsd('browserless', 1);
  const thirtySeconds = computeBrowserSessionCostUsd('browserless', 30);
  const thirtyOneSeconds = computeBrowserSessionCostUsd('browserless', 31);
  const sixtySeconds = computeBrowserSessionCostUsd('browserless', 60);
  assert.equal(oneSecond, thirtySeconds);
  assert.equal(thirtyOneSeconds, sixtySeconds);
  assert.ok(thirtyOneSeconds! > thirtySeconds!);
});
