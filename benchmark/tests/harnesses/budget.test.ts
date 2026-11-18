// Tests budget.ts's allocation projection against pricing.json's real track2_allocation entries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectHarnessBudget, projectTrack2Budget, formatBudgetLine } from '../../harnesses/budget.js';

const browserbase = { name: 'browserbase-agents-api', pricingProvider: 'browserbase' };
const firecrawl = { name: 'firecrawl-agent', pricingProvider: 'firecrawl' };
const browserlessAgent = { name: 'browserless-agent', pricingProvider: 'browserless' };

test('browserbase: 1 agent run per task-trial, exact count, breaches Developer at 50 tasks x 3 trials', () => {
  const b = projectHarnessBudget(browserbase, 50, 3);
  assert.equal(b.unit, 'agent_runs');
  assert.equal(b.projectedUnits, 150);
  assert.equal(b.projectionIsUpperBound, false);
  assert.equal(b.includedMonthly, 15); // Developer
  assert.equal(b.verdict, 'over');
});

test('browserbase: still over its Developer allocation even at trials=1', () => {
  assert.equal(projectHarnessBudget(browserbase, 50, 1).verdict, 'over');
});

test('browserbase: within allocation for a small scoped run', () => {
  const b = projectHarnessBudget(browserbase, 5, 3);
  assert.equal(b.projectedUnits, 15);
  assert.equal(b.verdict, 'ok'); // exactly at the allocation, not over
});

test('firecrawl: no published per-call credit cost yields unquantifiable, never a guessed number', () => {
  const b = projectHarnessBudget(firecrawl, 50, 3);
  assert.equal(b.verdict, 'unquantifiable');
  assert.equal(b.projectedUnits, undefined);
});

test('a provider with no track2_allocation block is not flagged as a risk', () => {
  const b = projectHarnessBudget(browserlessAgent, 50, 3);
  assert.equal(b.verdict, 'no-allocation');
  assert.equal(b.projectedUnits, undefined);
});

test('projectTrack2Budget returns one verdict per harness, in order', () => {
  const rows = projectTrack2Budget([browserbase, firecrawl, browserlessAgent], 50, 3);
  assert.deepEqual(
    rows.map((r) => r.verdict),
    ['over', 'unquantifiable', 'no-allocation'],
  );
});

test('formatBudgetLine does not mark exact projections as upper bounds', () => {
  assert.doesNotMatch(formatBudgetLine(projectHarnessBudget(browserbase, 50, 3)), /up to/);
});
