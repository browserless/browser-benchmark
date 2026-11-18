// Tests aggregate.ts's success-rate/judge-error exclusion and the percentile/mean edge cases the review flagged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSuccessStats,
  percentile,
  mean,
  computeHarnessStats,
  computeShapeRows,
  successExecutionTimes,
} from '../../harnesses/aggregate.js';
import { TASK_SHAPES } from '../../../shared/results-schema.js';

test('computeSuccessStats: empty trial set yields undefined successRate, zero judgeErrorRate', () => {
  const stats = computeSuccessStats([]);
  assert.equal(stats.successRate, undefined);
  assert.equal(stats.judgeErrorRate, 0);
});

test('computeSuccessStats: a judge failure is excluded from the denominator, not counted as a wrong answer', () => {
  // a judge error must not count as a loss — would deflate successRate to 1/3 instead of the real 0.5
  const stats = computeSuccessStats([
    { success: true },
    { success: false },
    { success: false, judgeError: 'invalid x-api-key' },
  ]);
  assert.equal(stats.successRate, 0.5);
  assert.ok(Math.abs(stats.judgeErrorRate - 1 / 3) < 1e-9);
});

test('computeSuccessStats: every trial judge-errored yields undefined successRate, not 0', () => {
  const stats = computeSuccessStats([
    { success: false, judgeError: 'invalid x-api-key' },
    { success: false, judgeError: 'invalid x-api-key' },
  ]);
  assert.equal(stats.successRate, undefined);
  assert.equal(stats.judgeErrorRate, 1);
});

test('mean: empty array returns undefined, not NaN', () => {
  assert.equal(mean([]), undefined);
});

test('mean: computes the arithmetic mean', () => {
  assert.equal(mean([1, 2, 3]), 2);
});

test('percentile: p95 of a small sample picks a real element, not an interpolated one', () => {
  const values = [10, 20, 30, 40, 50];
  assert.equal(percentile(values, 95), 50);
});

test('percentile: single-element sample returns that element regardless of p', () => {
  assert.equal(percentile([42], 50), 42);
  assert.equal(percentile([42], 99), 42);
});

test('computeHarnessStats: costPerSuccessfulTaskUsd divides total spend (successes AND failures) by success count', () => {
  const stats = computeHarnessStats([
    { success: false, errorType: 'agent-error', executionTimeS: 1, totalTaskCostUsd: 1 },
    { success: false, errorType: 'agent-error', executionTimeS: 1, totalTaskCostUsd: 1 },
    { success: true, errorType: 'none', executionTimeS: 1, totalTaskCostUsd: 0.1 },
  ]);
  assert.ok(Math.abs(stats.costPerSuccessfulTaskUsd! - 2.1) < 1e-9);
  assert.equal(stats.costCoverageRate, 1);
});

test('computeHarnessStats: incomplete cost coverage withholds totals instead of understating spend', () => {
  const stats = computeHarnessStats([
    { success: true, errorType: 'none', executionTimeS: 1, totalTaskCostUsd: 0.1 },
    { success: true, errorType: 'none', executionTimeS: 1 },
  ]);
  assert.equal(stats.costCoverageRate, 0.5);
  assert.equal(stats.avgTotalTaskCostUsd, undefined);
  assert.equal(stats.costPerSuccessfulTaskUsd, undefined);
  assert.equal(stats.costEfficiency, undefined);
});

test('computeHarnessStats: timeoutRate counts only errorType timeout trials', () => {
  const stats = computeHarnessStats([
    { success: false, errorType: 'timeout', executionTimeS: 300 },
    { success: false, errorType: 'agent-error', executionTimeS: 1 },
    { success: true, errorType: 'none', executionTimeS: 1 },
  ]);
  assert.ok(Math.abs(stats.timeoutRate! - 1 / 3) < 1e-9);
});

test('computeHarnessStats: an empty trial set produces undefined rates, not NaN or 0', () => {
  const stats = computeHarnessStats([]);
  assert.equal(stats.successRate, undefined);
  assert.equal(stats.timeoutRate, undefined);
  assert.equal(stats.avgExecutionTimeS, undefined);
  assert.equal(stats.costPerSuccessfulTaskUsd, undefined);
  assert.equal(stats.costEfficiency, undefined);
});

test('computeShapeRows: omits shapes with zero trials instead of reporting a zeroed-out row', () => {
  const trials = [
    { success: true, shape: 'read' as const },
    { success: false, shape: 'read' as const },
  ];
  const rows = computeShapeRows(trials, (t) => t.shape, ['read', 'form']);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].shape, 'read');
  assert.equal(rows[0].trials, 2);
  assert.equal(rows[0].successRate, 0.5);
});

test('computeShapeRows: groups trials by shape independently of each other', () => {
  const trials = [
    { success: true, shape: 'read' as const },
    { success: true, shape: 'form' as const },
    { success: false, shape: 'form' as const },
  ];
  const rows = computeShapeRows(trials, (t) => t.shape, ['read', 'form']);
  const readRow = rows.find((r) => r.shape === 'read')!;
  const formRow = rows.find((r) => r.shape === 'form')!;
  assert.equal(readRow.successRate, 1);
  assert.equal(formRow.successRate, 0.5);
  assert.equal(formRow.trials, 2);
});

test('TASK_SHAPES is the list every shape aggregate iterates', () => {
  // canary against a shape being silently dropped/reordered, which would drop an aggregate row everywhere
  assert.equal(TASK_SHAPES.length, 5);
  assert.deepEqual([...TASK_SHAPES], ['read', 'form', 'search-filter', 'transactional', 'artifact']);
});

test('computeShapeRows accepts the shared readonly TASK_SHAPES tuple directly', () => {
  const rows = computeShapeRows(
    [
      { success: true, shape: 'read' as const },
      { success: false, shape: 'artifact' as const },
    ],
    (t) => t.shape,
    TASK_SHAPES,
  );
  assert.deepEqual(
    rows.map((r) => r.shape),
    ['read', 'artifact'],
  );
});

test('successExecutionTimes: excludes failures and judge errors, keeping only judged successes', () => {
  const times = successExecutionTimes([
    { success: false, errorType: 'agent-error', executionTimeS: 0 },
    { success: false, errorType: 'timeout', executionTimeS: 300 },
    { success: true, judgeError: 'judge 503', executionTimeS: 5 },
    { success: true, executionTimeS: 42 },
  ] as never);
  assert.deepEqual(times, [42]);
});

test('computeHarnessStats: a fast-failing harness is not credited with its failure timings', () => {
  // The bias this guards: an instant agent-error stamps executionTimeS 0 (run-agentic.ts's throw path),
  // so averaging over all trials would report 20.5s for a harness whose only real run took 41s.
  const stats = computeHarnessStats([
    { success: false, errorType: 'agent-error', executionTimeS: 0 },
    { success: true, errorType: 'none', executionTimeS: 41 },
  ]);
  assert.equal(stats.avgExecutionTimeS, 41);
  assert.equal(stats.p95ExecutionTimeS, 41);
  // The failure still shows up where it belongs.
  assert.equal(stats.successRate, 0.5);
});

test('computeHarnessStats: a timeout does not inflate timing stats either', () => {
  const stats = computeHarnessStats([
    { success: false, errorType: 'timeout', executionTimeS: 300 },
    { success: true, errorType: 'none', executionTimeS: 10 },
  ]);
  assert.equal(stats.avgExecutionTimeS, 10);
  assert.ok(Math.abs(stats.timeoutRate! - 0.5) < 1e-9);
});

test('computeHarnessStats: an all-failure harness reports undefined timings, not zeroes', () => {
  const stats = computeHarnessStats([
    { success: false, errorType: 'agent-error', executionTimeS: 0 },
    { success: false, errorType: 'bot-blocked', executionTimeS: 2 },
  ]);
  assert.equal(stats.avgExecutionTimeS, undefined);
  assert.equal(stats.p95ExecutionTimeS, undefined);
  assert.equal(stats.successRate, 0);
});
