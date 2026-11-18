import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historyEntry, type HistoryEntry } from './aggregate';
import { loadTrackRuns } from './loader';
import { githubResultFile, monthlyRunHistory } from './run-history';

const entry = (fileName: string, timestamp: string): HistoryEntry => ({
  fileName,
  timestamp,
  track: 'track1',
  gitSha: null,
  gitDirty: false,
  region: 'us-west',
  nodeVersion: 'v24.20.0',
  providerCount: 8,
  rowCount: 1,
  targetSetSchemaVersions: { baseline: 2, protected: 3 },
  pricingSchemaVersion: 2,
  pricingLastUpdated: '2026-08-07',
});

test('monthly history groups fixed UTC-month fixtures and orders months and files newest first', () => {
  const history = [
    entry('september.jsonl', '2026-09-30T23:59:59.999Z'),
    entry('october-early.jsonl', '2026-10-01T00:00:00.000Z'),
    entry('november.jsonl', '2026-11-01T00:00:00.000Z'),
    entry('october-late.jsonl', '2026-10-31T23:59:59.999Z'),
  ];
  const original = structuredClone(history);
  const months = monthlyRunHistory(history);
  assert.deepEqual(
    months.map((month) => month.label),
    ['November 2026', 'October 2026', 'September 2026'],
  );
  assert.deepEqual(
    months.map((month) => month.files.map((file) => file.fileName)),
    [['november.jsonl'], ['october-late.jsonl', 'october-early.jsonl'], ['september.jsonl']],
  );
  assert.equal(months.flatMap((month) => month.files).length, history.length);
  assert.deepEqual(history, original);
  assert.deepEqual(monthlyRunHistory([]), []);
});

test('published monthly history preserves every manifest file without mutating its input', () => {
  const history = loadTrackRuns('track1').map(historyEntry);
  const original = structuredClone(history);
  const months = monthlyRunHistory(history);
  assert.equal(months.flatMap((month) => month.files).length, history.length);
  assert.deepEqual(
    months.flatMap((month) => month.files.map((file) => file.fileName)).sort(),
    history.map((file) => file.fileName).sort(),
  );
  for (let i = 1; i < months.length; i++) assert.ok(months[i - 1].id > months[i].id);
  assert.deepEqual(history, original);
});

test('GitHub results links use the publication ref, not the older measurement source', () => {
  const file = 'track1-2026-10-us-west.jsonl';
  assert.equal(
    githubResultFile(file, 'bbf3edc'),
    `https://github.com/browserless/browser-benchmark/blob/bbf3edc/official_results/${file}`,
  );
  assert.equal(
    githubResultFile('file name.jsonl', 'fix/results'),
    'https://github.com/browserless/browser-benchmark/blob/fix%2Fresults/official_results/file%20name.jsonl',
  );
});
