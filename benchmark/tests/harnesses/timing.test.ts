import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elapsed, timeoutResult, abortAwareErrorResult } from '../../harnesses/timing.js';

test('elapsed: reports seconds, not milliseconds', () => {
  const start = Date.now() - 2500;
  const result = elapsed(start);
  assert.ok(result >= 2.5 && result < 3, `expected ~2.5s, got ${result}`);
});

test('timeoutResult: builds a well-formed timeout TaskResult', () => {
  const result = timeoutResult(Date.now() - 1000);
  assert.equal(result.success, false);
  assert.equal(result.errorType, 'timeout');
  assert.ok(result.executionTimeS >= 1);
});

test('timeoutResult: merges extra fields in without dropping the timeout shape', () => {
  const result = timeoutResult(Date.now(), { stepsTaken: 4, llmInputTokens: 100 });
  assert.equal(result.errorType, 'timeout');
  assert.equal(result.stepsTaken, 4);
  assert.equal(result.llmInputTokens, 100);
});

test('abortAwareErrorResult: reports a clean timeout when the signal fired', () => {
  const controller = new AbortController();
  controller.abort();
  const result = abortAwareErrorResult(Date.now(), controller.signal, new Error('boom'));
  assert.equal(result.errorType, 'timeout');
  assert.equal(result.errorMessage, undefined);
});

test('abortAwareErrorResult: reports agent-error with the real message when the signal did not fire', () => {
  const result = abortAwareErrorResult(Date.now(), undefined, new Error('boom'));
  assert.equal(result.errorType, 'agent-error');
  assert.equal(result.errorMessage, 'boom');
});

test('abortAwareErrorResult: stringifies a non-Error thrown value', () => {
  const result = abortAwareErrorResult(Date.now(), undefined, 'a raw string throw');
  assert.equal(result.errorMessage, 'a raw string throw');
});

test('abortAwareErrorResult: merges extra fields on the agent-error path too', () => {
  const result = abortAwareErrorResult(Date.now(), undefined, new Error('boom'), { stepsTaken: 2 });
  assert.equal(result.stepsTaken, 2);
});
