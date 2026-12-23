import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  harnessAggregateRowSchema,
  manifestSchema,
  parsePersistedRun,
  taskSchema,
  track1MetadataSchema,
  track1RowSchema,
} from './results-schema.js';
import { track1MetadataFixture, track1RowFixture } from './test-fixtures.js';

test('canonical schemas accept a Track 1 run without changing null provenance', () => {
  const metadata = track1MetadataFixture();
  const row = track1RowFixture({
    firstBatch: {
      isIsolatedColdStart: true,
      iterations: [
        {
          sessionReadyMs: null,
          navigationMs: null,
          fullRoundTripMs: null,
          failed: true,
          blocked: false,
          errorMessage: 'fixture failure',
        },
      ],
    },
  });
  const run = parsePersistedRun('fixture.jsonl', `${JSON.stringify(metadata)}\n${JSON.stringify(row)}\n`);
  assert.equal(run.metadata.track, 'track1');
  assert.equal(run.rows.length, 1);
  if (run.metadata.track !== 'track1') assert.fail('expected Track 1');
  const rows = run.rows as import('./results-schema.js').Track1Row[];
  assert.ok(rows.some((row) => row.firstBatch.iterations.some((iteration) => iteration.navigationMs === null)));
});

test('Track 1 accepts only the concurrency levels supported by the runner and website', () => {
  const row = track1RowFixture();
  for (const concurrency of [1, 5]) assert.ok(track1RowSchema.safeParse({ ...row, concurrency }).success);
  for (const concurrency of [0, 2, 3, 10])
    assert.equal(track1RowSchema.safeParse({ ...row, concurrency }).success, false);
});

test('Track 1 accepts optional multi-page session fields without breaking historical rows', () => {
  const row = track1RowFixture();
  assert.ok(track1RowSchema.safeParse(row).success);
  assert.ok(
    track1RowSchema.safeParse({
      ...row,
      scenario: 'multi-page',
      pagesPerSession: 3,
      pageTargets: ['a', 'b', 'c'],
      amortizedRoundTrip: { meanMs: 400, medianMs: 400, stdDevMs: 10, minMs: 390, maxMs: 410 },
      pages: [
        {
          target: 'a',
          url: 'https://example.com/a',
          navigation: { meanMs: 100, medianMs: 100, stdDevMs: 5, minMs: 90, maxMs: 110 },
          page: { meanMs: 140, medianMs: 140, stdDevMs: 5, minMs: 130, maxMs: 150 },
          failureRate: 0,
          blockedRate: 0,
          bypassRate: 1,
          sampleSize: 9,
        },
        {
          target: 'b',
          url: 'https://example.com/b',
          navigation: null,
          page: null,
          failureRate: 1,
          blockedRate: 0,
          bypassRate: 0,
          sampleSize: 9,
        },
        {
          target: 'c',
          url: 'https://example.com/c',
          navigation: { meanMs: 120, medianMs: 120, stdDevMs: 5, minMs: 110, maxMs: 130 },
          page: { meanMs: 160, medianMs: 160, stdDevMs: 5, minMs: 150, maxMs: 170 },
          failureRate: 0,
          blockedRate: 0,
          bypassRate: 1,
          sampleSize: 9,
        },
      ],
    }).success,
  );
});

test('Track 1 accepts optional provider-region provenance without breaking historical rows', () => {
  const row = track1RowFixture();
  assert.ok(track1RowSchema.safeParse(row).success);
  assert.ok(track1RowSchema.safeParse({ ...row, providerRegion: 'us-east-1' }).success);
  assert.equal(track1RowSchema.safeParse({ ...row, providerRegion: '' }).success, false);
});

test('Track 1 snapshot provenance is typed while remaining optional for historical runs', () => {
  const historical = track1MetadataFixture();
  assert.ok(track1MetadataSchema.safeParse(historical).success);
  const targetSnapshot = {
    month: '2026-10',
    seed: 'fixed-seed',
    snapshotHash: 'a'.repeat(64),
    corpusVersion: 'b'.repeat(64),
    taxonomyHash: 'c'.repeat(64),
    samplerVersion: 3,
    perCategory: 5,
    categoryCounts: { akamai: 5, cloudflare: 5 },
    targetIds: ['akamai-1', 'cloudflare-1'],
  };
  assert.ok(track1MetadataSchema.safeParse({ ...historical, targetSnapshot }).success);
  assert.equal(
    track1MetadataSchema.safeParse({ ...historical, targetSnapshot: { ...targetSnapshot, snapshotHash: 'bad' } })
      .success,
    false,
  );
});

test('canonical parser validates every row against its declared track', () => {
  const metadata = {
    type: 'run_metadata',
    track: 'track1',
    timestamp: '2026-01-01T00:00:00.000Z',
    gitSha: null,
    gitDirty: false,
    nodeVersion: 'v24.0.0',
    region: 'unknown',
    targetSetSchemaVersions: { baseline: 1 },
    targetSetOverride: null,
    pricingSchemaVersion: 1,
    pricingLastUpdated: '2026-01-01',
    sampleSize: 1,
  };
  assert.throws(
    () => parsePersistedRun('bad.jsonl', `${JSON.stringify(metadata)}\n${JSON.stringify({ aggregate: 'trial' })}\n`),
    /bad\.jsonl:2: result row failed validation/,
  );
});

test('manifest rejects traversal, non-JSONL filenames, and invalid digests', () => {
  const base = {
    track: 'track1',
    timestamp: '2026-01-01T00:00:00.000Z',
    gitSha: null,
    sha256: 'a'.repeat(64),
  };
  assert.throws(() => manifestSchema.parse([{ ...base, filename: '../secret.jsonl' }]));
  assert.throws(() => manifestSchema.parse([{ ...base, filename: 'run.json' }]));
  assert.throws(() => manifestSchema.parse([{ ...base, filename: 'run.jsonl', sha256: 'not-a-digest' }]));
});

test('Track 2 task schema requires a URL and one independent scoring rule', () => {
  const base = {
    id: 'example',
    description: 'Read the page',
    startingUrl: 'https://example.com',
    shape: 'read',
    groundTruth: 'Example Domain',
  };
  assert.ok(taskSchema.safeParse(base).success);
  assert.equal(taskSchema.safeParse({ ...base, startingUrl: 'not a URL' }).success, false);
  assert.equal(taskSchema.safeParse({ ...base, groundTruth: undefined }).success, false);
  assert.equal(taskSchema.safeParse({ ...base, dynamicGroundTruth: 'hn-top-story' }).success, false);
  assert.equal(taskSchema.safeParse({ ...base, expectedArtifact: 'png' }).success, false);
  assert.ok(
    taskSchema.safeParse({ ...base, shape: 'artifact', groundTruth: undefined, expectedArtifact: 'png' }).success,
  );
});

test('Track 2 aggregate rates are constrained to zero through one', () => {
  const row = {
    aggregate: 'harness',
    harness: 'example',
    category: 'autonomous-hosted',
    trialsPerTask: 1,
    taskCount: 1,
    successRate: 1,
    judgeErrorRate: 0,
    timeoutRate: 0,
    costCoverageRate: 0,
  };
  assert.ok(harnessAggregateRowSchema.safeParse(row).success);
  assert.equal(harnessAggregateRowSchema.safeParse({ ...row, successRate: 1.01 }).success, false);
  assert.equal(harnessAggregateRowSchema.safeParse({ ...row, costCoverageRate: -0.1 }).success, false);
});
