import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { RunFile } from '../../../shared/results-schema';
import { track1RowFixture } from '../../../shared/test-fixtures';
import {
  hasCompleteTrack1Coverage,
  loadTrack2Runs,
  loadTrackRuns,
  preferredTrack1Run,
  prioritizeTrack1Runs,
} from './loader';

const metadata = (timestamp: string) => ({
  type: 'run_metadata',
  track: 'track1',
  timestamp,
  gitSha: 'abc',
  gitDirty: false,
  nodeVersion: 'v24',
  region: 'test',
  targetSetSchemaVersions: { baseline: 1 },
  targetSetOverride: null,
  pricingSchemaVersion: 1,
  pricingLastUpdated: '2026-01-01',
  sampleSize: 1,
});

const sha256 = (content: string): string => createHash('sha256').update(content).digest('hex');

test('loads only selected published files and orders them chronologically across timezone offsets', () => {
  const dir = mkdtempSync(join(tmpdir(), 'results-loader-'));
  try {
    const oldContent = fixture('2026-01-02T00:00:00.000+02:00');
    const newContent = fixture('2026-01-01T23:00:00.000Z');
    writeFileSync(join(dir, 'old.jsonl'), oldContent);
    writeFileSync(join(dir, 'new.jsonl'), newContent);
    writeFileSync(join(dir, 'unpublished.jsonl'), 'not json');
    writeFileSync(join(dir, 'track2.jsonl'), 'not json');
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify([
        {
          track: 'track1',
          filename: 'old.jsonl',
          timestamp: '2026-01-02T00:00:00.000+02:00',
          gitSha: 'abc',
          sha256: sha256(oldContent),
        },
        {
          track: 'track2',
          filename: 'track2.jsonl',
          timestamp: '2026-01-03T00:00:00.000Z',
          gitSha: 'abc',
          sha256: sha256('not json'),
        },
        {
          track: 'track1',
          filename: 'new.jsonl',
          timestamp: '2026-01-01T23:00:00.000Z',
          gitSha: 'abc',
          sha256: sha256(newContent),
        },
      ]),
    );
    assert.deepEqual(
      loadTrackRuns('track1', dir).map((run) => run.fileName),
      ['new.jsonl', 'old.jsonl'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects manifest/header mismatches', () => {
  const dir = mkdtempSync(join(tmpdir(), 'results-loader-'));
  try {
    const content = fixture('2026-01-01T00:00:00.000Z');
    writeFileSync(join(dir, 'run.jsonl'), content);
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify([
        {
          track: 'track1',
          filename: 'run.jsonl',
          timestamp: '2026-02-01T00:00:00.000Z',
          gitSha: 'abc',
          sha256: sha256(content),
        },
      ]),
    );
    assert.throws(() => loadTrackRuns('track1', dir), /does not match manifest/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prefers the complete US West run without hiding newer partial regional runs', () => {
  const run = (fileName: string, region: string, targetSets: Array<'baseline' | 'protected'>): RunFile =>
    ({
      fileName,
      meta: { region } as RunFile['meta'],
      rows: targetSets.map(
        (targetSet) =>
          ({ targetSet, stealthTier: targetSet === 'protected' ? 'full' : 'none' }) as RunFile['rows'][number],
      ),
    }) as RunFile;
  const newestEuBaseline = run('eu-baseline.jsonl', 'eu-west', ['baseline']);
  const eastBaseline = run('east-baseline.jsonl', 'us-east', ['baseline']);
  const westComplete = run('west-complete.jsonl', 'us-west', ['baseline', 'protected']);
  const olderEuComplete = run('eu-complete.jsonl', 'eu-west', ['baseline', 'protected']);
  const runs = [newestEuBaseline, eastBaseline, westComplete, olderEuComplete];

  assert.equal(hasCompleteTrack1Coverage(newestEuBaseline), false);
  assert.equal(hasCompleteTrack1Coverage(westComplete), true);
  const controlOnly = {
    ...westComplete,
    rows: westComplete.rows.map((row) => ({ ...row, stealthTier: 'none' as const })),
  };
  assert.equal(hasCompleteTrack1Coverage(controlOnly), false);
  assert.equal(preferredTrack1Run([controlOnly, westComplete]), westComplete);
  assert.equal(preferredTrack1Run(runs), westComplete);
  assert.deepEqual(
    prioritizeTrack1Runs(runs).map((candidate) => candidate.fileName),
    ['west-complete.jsonl', 'eu-baseline.jsonl', 'east-baseline.jsonl', 'eu-complete.jsonl'],
  );
});

test('rejects a published file whose contents do not match its manifest digest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'results-loader-'));
  try {
    const content = fixture('2026-01-01T00:00:00.000Z');
    writeFileSync(join(dir, 'run.jsonl'), `${content}tampered\n`);
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify([
        {
          track: 'track1',
          filename: 'run.jsonl',
          timestamp: '2026-01-01T00:00:00.000Z',
          gitSha: 'abc',
          sha256: sha256(content),
        },
      ]),
    );
    assert.throws(() => loadTrackRuns('track1', dir), /SHA-256 does not match manifest/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('falls back to the canonical regional baseline when no complete run exists', () => {
  const east = {
    fileName: 'east.jsonl',
    meta: { region: 'us-east' },
    rows: [{ targetSet: 'baseline' }],
  } as RunFile;
  const west = {
    fileName: 'west.jsonl',
    meta: { region: 'us-west' },
    rows: [{ targetSet: 'baseline' }],
  } as RunFile;

  assert.equal(preferredTrack1Run([east, west]), west);
  assert.equal(preferredTrack1Run([]), undefined);
});

test('loads and validates published Track 2 files independently from Track 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'results-loader-track2-'));
  try {
    const timestamp = '2026-10-08T20:00:00.000Z';
    const task = {
      id: 'task-1',
      description: 'Read the page and report the title',
      startingUrl: 'https://example.com',
      groundTruth: 'Example Domain',
      shape: 'read',
    };
    const header = {
      type: 'run_metadata',
      track: 'track2',
      timestamp,
      gitSha: 'abc',
      gitDirty: false,
      nodeVersion: 'v24',
      region: 'github-hosted-unknown',
      taskSetSchemaVersion: 18,
      trialsPerTask: 1,
      selectedHarnesses: ['example-agent'],
      tasks: [task],
    };
    const row = {
      aggregate: 'harness',
      harness: 'example-agent',
      category: 'autonomous-hosted',
      trialsPerTask: 1,
      taskCount: 1,
      successRate: 1,
      judgeErrorRate: 0,
      avgExecutionTimeS: 2,
      p95ExecutionTimeS: 2,
      timeoutRate: 0,
      costCoverageRate: 0,
    };
    const content = `${JSON.stringify(header)}\n${JSON.stringify(row)}\n`;
    writeFileSync(join(dir, 'track2.jsonl'), content);
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify([
        { track: 'track2', filename: 'track2.jsonl', timestamp, gitSha: 'abc', sha256: sha256(content) },
      ]),
    );
    const [run] = loadTrack2Runs(dir);
    assert.equal(run.fileName, 'track2.jsonl');
    assert.equal(run.meta.track, 'track2');
    assert.equal(run.rows[0].aggregate, 'harness');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixture(timestamp: string): string {
  return `${JSON.stringify(metadata(timestamp))}\n${JSON.stringify(track1RowFixture())}\n`;
}
