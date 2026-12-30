import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chunkTargetsForSessions,
  parsePagesPerSession,
  parseScenarioSelection,
  sequenceId,
  summarizeMultiPage,
  type MultiPageSessionResult,
  type PageVisitResult,
} from '../../providers/multi-page.js';
import { BASELINE_TARGETS, type Target } from '../../providers/targets.js';

function target(id: string): Target {
  return { id, url: `https://example.test/${id}`, containsText: id };
}

function page(id: string, overrides: Partial<PageVisitResult> = {}): PageVisitResult {
  return {
    target: id,
    url: `https://example.test/${id}`,
    navigationMs: 100,
    pageMs: 150,
    failed: false,
    blocked: false,
    ...overrides,
  };
}

function session(overrides: Partial<MultiPageSessionResult> = {}): MultiPageSessionResult {
  const pages = overrides.pages ?? [page('a'), page('b'), page('c')];
  return {
    sessionReadyMs: 200,
    fullRoundTripMs: 800,
    amortizedRoundTripMs: 800 / 3,
    failed: false,
    blocked: false,
    navigationModel: 'client',
    browserVersion: 'Chrome/fixture',
    pages,
    ...overrides,
  };
}

test('chunkTargetsForSessions packs the current baseline catalog into sessions of 3 to 5 pages', () => {
  const chunks = chunkTargetsForSessions(BASELINE_TARGETS, 4);
  assert.ok(chunks.length > 1);
  assert.deepEqual(
    chunks.flatMap((chunk) => chunk.map((item) => item.id)),
    BASELINE_TARGETS.map((item) => item.id),
  );
  for (const chunk of chunks) {
    assert.ok(chunk.length >= 3 && chunk.length <= 5);
  }
});

test('chunkTargetsForSessions merges or splits a short remainder without dropping targets', () => {
  const five = [target('a'), target('b'), target('c'), target('d'), target('e')];
  assert.deepEqual(
    chunkTargetsForSessions(five, 4).map((chunk) => chunk.map((item) => item.id)),
    [['a', 'b', 'c', 'd', 'e']],
  );

  const six = [...five, target('f')];
  assert.deepEqual(
    chunkTargetsForSessions(six, 4).map((chunk) => chunk.map((item) => item.id)),
    [
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ],
  );
});

test('parseScenarioSelection and parsePagesPerSession keep the historical single-page default', () => {
  assert.deepEqual(parseScenarioSelection(undefined), ['single-page']);
  assert.deepEqual(parseScenarioSelection('both'), ['single-page', 'multi-page']);
  assert.equal(parsePagesPerSession(undefined), 4);
  assert.throws(() => parseScenarioSelection('burst'), /--scenario/);
  assert.throws(() => parsePagesPerSession('2'), /--pages-per-session/);
  assert.throws(() => parsePagesPerSession('6'), /--pages-per-session/);
});

test('sequenceId is stable and derived from the packed target ids', () => {
  assert.equal(sequenceId([target('a'), target('b'), target('c')]), 'multi-page:a+b+c');
});

test('summarizeMultiPage records session and per-page timings and keeps failed pages out of latency stats', () => {
  const results = [
    session(),
    session({
      pages: [
        page('a'),
        page('b', { blocked: true, errorMessage: 'challenge' }),
        page('c', { failed: true, errorMessage: 'timeout' }),
      ],
      amortizedRoundTripMs: 800,
    }),
    session({ sessionReadyMs: 220, fullRoundTripMs: 840, amortizedRoundTripMs: 280 }),
  ];
  const summary = summarizeMultiPage(results, 1);

  assert.equal(summary.sampleSize, 2);
  assert.equal(summary.firstBatch.iterations.length, 1);
  assert.equal(summary.firstBatch.iterations[0].pages?.length, 3);
  assert.equal(summary.pages.length, 3);
  assert.equal(summary.pages[1].blockedRate, 0.5);
  assert.equal(summary.pages[2].failureRate, 0.5);
  assert.ok(summary.sessionReady);
  assert.ok(summary.fullRoundTrip);
  assert.ok(summary.amortizedRoundTrip);
  assert.equal(summary.bypassRate, 4 / 6);
  assert.equal(summary.allFailed, false);
});
