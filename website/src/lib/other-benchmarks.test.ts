import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  formatValue,
  latestRunDate,
  loadOtherBenchmarks,
  logoFor,
  otherBenchmarkSchema,
  sortRows,
  type OtherBenchmark,
} from './other-benchmarks';

function bench(overrides: Partial<OtherBenchmark> = {}): OtherBenchmark {
  return {
    schema_version: 1,
    slug: 'example',
    display_order: 1,
    name: 'Example',
    publisher: 'Example Co',
    published_url: 'https://example.com/post',
    harness_url: 'https://example.com/harness',
    harness_commit: null,
    rerun_url: 'https://example.com/rerun',
    summary: 'Measures something.',
    measures: 'Something.',
    method: ['Ran it.'],
    runs: [{ label: 'Rerun', date: '2026-11-30', region: 'SFO region', detail: 'Once' }],
    columns: [{ key: 'score', label: 'Score', format: 'percent' }],
    sort: [{ key: 'score', direction: 'desc' }],
    rows: [
      { label: 'A', measured_by: 'Example Co', values: { score: 0.5 } },
      { label: 'B', measured_by: 'Example Co', values: { score: null } },
      { label: 'C', measured_by: 'Rerun', values: { score: 0.9 } },
    ],
    caveats: [],
    ...overrides,
  };
}

describe('otherBenchmarkSchema', () => {
  it('accepts every committed outside benchmark', () => {
    const loaded = loadOtherBenchmarks();
    assert.ok(loaded.length >= 1);
  });

  it('accepts a benchmark shown from the publisher only, with no harness or rerun', () => {
    assert.equal(otherBenchmarkSchema.safeParse(bench({ harness_url: null, rerun_url: null })).success, true);
  });

  it('accepts raw data published without a harness, and rejects a malformed data link', () => {
    assert.equal(
      otherBenchmarkSchema.safeParse(bench({ harness_url: null, data_url: 'https://example.com/data' })).success,
      true,
    );
    assert.equal(otherBenchmarkSchema.safeParse(bench({ data_url: 'not a url' })).success, false);
  });

  it('rejects a sort key that is not a column', () => {
    const result = otherBenchmarkSchema.safeParse(bench({ sort: [{ key: 'missing', direction: 'asc' }] }));
    assert.equal(result.success, false);
  });

  it('rejects a percent outside 0-1 and a row missing a column', () => {
    assert.equal(
      otherBenchmarkSchema.safeParse(bench({ rows: [{ label: 'A', measured_by: 'X', values: { score: 94.5 } }] }))
        .success,
      false,
    );
    assert.equal(
      otherBenchmarkSchema.safeParse(bench({ rows: [{ label: 'A', measured_by: 'X', values: {} }] })).success,
      false,
    );
  });

  it('rejects a file whose slug does not match its name', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'other-bench-'));
    fs.writeFileSync(path.join(dir, 'wrong-name.json'), JSON.stringify(bench()));
    assert.throws(() => loadOtherBenchmarks(dir), /does not match the file name/);
  });
});

describe('sortRows', () => {
  it('orders by the declared keys only, with nulls last', () => {
    assert.deepEqual(
      sortRows(bench()).map((r) => r.label),
      ['C', 'A', 'B'],
    );
  });

  it('breaks ties with later keys, then file order', () => {
    const b = bench({
      columns: [
        { key: 'fail', label: 'Fail', format: 'integer' },
        { key: 'pass', label: 'Pass', format: 'integer' },
      ],
      sort: [
        { key: 'fail', direction: 'asc' },
        { key: 'pass', direction: 'desc' },
      ],
      rows: [
        { label: 'first', measured_by: 'X', values: { fail: 0, pass: 10 } },
        { label: 'second', measured_by: 'X', values: { fail: 0, pass: 12 } },
        { label: 'third', measured_by: 'X', values: { fail: 0, pass: 10 } },
      ],
    });
    assert.deepEqual(
      sortRows(b).map((r) => r.label),
      ['second', 'first', 'third'],
    );
  });
});

describe('formatValue', () => {
  it('formats each column type and missing values', () => {
    assert.equal(formatValue(0.945, 'percent'), '94.5%');
    assert.equal(formatValue(3, 'integer'), '3');
    assert.equal(formatValue(98, 'decimal'), '98');
    assert.equal(formatValue('189/200', 'text'), '189/200');
    assert.equal(formatValue(null, 'percent'), '—');
  });
});

describe('latestRunDate', () => {
  it('returns the latest run date, treating a month as its first day', () => {
    const b = bench({
      runs: [
        { label: 'A', date: '2026-02', region: null, detail: 'x' },
        { label: 'B', date: '2026-11-30', region: null, detail: 'y' },
      ],
    });
    assert.equal(latestRunDate(b), '2026-11-30');
  });
});

describe('logoFor', () => {
  it('matches row labels by provider prefix', () => {
    assert.equal(logoFor("Browserless (Browser Use's run)"), 'browserless');
    assert.equal(logoFor('Browser Use Cloud'), 'browserusecloud');
    assert.equal(logoFor('Anchor Browser'), 'anchorbrowser');
    assert.equal(logoFor('Browserbase (standard)'), 'browserbase');
    assert.equal(logoFor('Bright Data Web Unlocker'), 'brightdata');
    assert.equal(logoFor('ZenRows Scraping Browser'), 'zenrows');
    assert.equal(logoFor('Playwright browser, no unblocker'), null);
  });

  it('points only at logos that exist', () => {
    const labels = loadOtherBenchmarks(path.resolve('official_results/other-benchmarks')).flatMap((b) =>
      b.rows.map((r) => r.label),
    );
    for (const slug of new Set(labels.map(logoFor).filter((s): s is string => !!s))) {
      assert.ok(fs.existsSync(path.resolve('website/public/logos', `${slug}.png`)), `missing logo ${slug}`);
    }
  });
});
