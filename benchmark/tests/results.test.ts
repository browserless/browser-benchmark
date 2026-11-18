// Tests results.ts's metadata header + row persistence; writes to a temp dir, cleans up after itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createResultsWriter } from '../results.js';
import { track1RowFixture } from '../../shared/test-fixtures.js';

test('createResultsWriter writes a run_metadata header row first, then each reported row', () => {
  const dir = mkdtempSync(join(tmpdir(), 'browser-benchmark-results-test-'));
  try {
    const metadata = {
      targetSetSchemaVersions: { baseline: 1 },
      targetSetOverride: null,
      pricingSchemaVersion: 1,
      pricingLastUpdated: '2026-01-01',
      sampleSize: 1,
      providerRegions: { browserbase: 'us-east-1', hyperbrowser: 'us-east' },
    };
    const row = track1RowFixture({ provider: 'browserless' });
    const writer = createResultsWriter('track1', metadata, dir);
    writer.writeRow(row);
    writer.writeRow({ ...row, provider: 'notte' });

    const lines = readFileSync(writer.path, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(lines.length, 3);
    assert.equal(lines[0].type, 'run_metadata');
    assert.equal(lines[0].track, 'track1');
    assert.equal(lines[0].pricingSchemaVersion, 1);
    assert.deepEqual(lines[0].providerRegions, { browserbase: 'us-east-1', hyperbrowser: 'us-east' });
    assert.equal(typeof lines[0].nodeVersion, 'string');
    // null when git isn't available (e.g. an exported tarball with no .git dir) — must not force a boolean
    assert.ok(lines[0].gitDirty === null || typeof lines[0].gitDirty === 'boolean');
    assert.equal(lines[1].provider, 'browserless');
    assert.equal(lines[2].provider, 'notte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createResultsWriter rejects malformed rows before appending them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'browser-benchmark-results-test-'));
  try {
    const writer = createResultsWriter(
      'track1',
      {
        targetSetSchemaVersions: { baseline: 1 },
        targetSetOverride: null,
        pricingSchemaVersion: 1,
        pricingLastUpdated: '2026-01-01',
        sampleSize: 1,
      },
      dir,
    );
    assert.throws(() => writer.writeRow({ provider: 'kernel' }), /Invalid input/);
    assert.equal(readFileSync(writer.path, 'utf8').trim().split('\n').length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
