import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildRegionalSummary,
  buildSummary,
  computeCell,
  computeDegradation,
  findCell,
  hasFullStealthCoverage,
  mean,
  median,
  medianByPlan,
  repriceRun,
  rowLatencyMs,
} from './aggregate';
import { classifyRow, providerScopeStatus, classifyErrorMessage } from './classify';
import { parseRunFile, type PricingInfo } from './loader';
import type { ResultRow, RunFile } from '../../../shared/results-schema';

// ---------------------------------------------------------------------------
// fixtures

function makeRow(overrides: Partial<ResultRow> = {}): ResultRow {
  return {
    provider: 'example',
    stealthTier: 'none',
    region: 'us-east',
    targetSet: 'baseline',
    target: 'target-a',
    concurrency: 1,
    firstBatch: {
      isIsolatedColdStart: true,
      iterations: [
        {
          sessionReadyMs: 1000,
          navigationMs: 500,
          fullRoundTripMs: 2000,
          failed: false,
          blocked: false,
          errorMessage: null,
        },
      ],
    },
    navigationModel: 'client',
    sessionReady: null,
    navigation: null,
    fullRoundTrip: null,
    failureRate: 0,
    blockedRate: 0,
    bypassRate: 1,
    sampleSize: 1,
    browserVersion: 'Chrome/151.0',
    allFailed: false,
    sampleErrorMessage: null,
    cost: null,
    proxyGbMeasured: false,
    captchaSolvesMeasured: false,
    url: 'https://example.com',
    ...overrides,
  };
}

const stats = (medianMs: number, stdDevMs = 100) => ({
  meanMs: medianMs,
  medianMs,
  stdDevMs,
  minMs: medianMs - 200,
  maxMs: medianMs + 200,
});

function sampledRow(overrides: Partial<ResultRow> = {}): ResultRow {
  return makeRow({
    sampleSize: 9,
    sessionReady: stats(1500),
    navigation: stats(600),
    fullRoundTrip: stats(3000, 250),
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// error classification (rule 3.3)

describe('classify', () => {
  it('classifies account/billing/auth errors as harness_error', () => {
    for (const msg of [
      'Launch requires at least $10 in paid balance to use CAPTCHA solving',
      '401 Unauthorized',
      '403 Forbidden',
      'invalid api key provided',
      'monthly quota exceeded',
      'no active subscription',
      '402 {"error":"Insufficient credits balance"}',
      'Account is out of credits',
      'You need at least $0.01 in credits to create a session',
      'Failed to create session: Pro plan limit exceeded',
    ]) {
      assert.equal(classifyErrorMessage(msg), 'harness_error');
    }
  });

  it('classifies timeouts and 5xx as infra_failure, not harness_error', () => {
    for (const msg of [
      'Navigation timeout of 30000 ms exceeded',
      'Unexpected server response: 503',
      'net::ERR_CONNECTION_CLOSED at https://example.com',
    ]) {
      assert.equal(classifyErrorMessage(msg), 'infra_failure');
    }
  });

  it('classifies a blocked row as blocked even when iterations also failed', () => {
    const row = makeRow({
      blockedRate: 0.5,
      bypassRate: 0.5,
      firstBatch: {
        isIsolatedColdStart: true,
        iterations: [
          {
            sessionReadyMs: null,
            navigationMs: null,
            fullRoundTripMs: null,
            failed: true,
            blocked: true,
            errorMessage: 'expected content absent after 30000ms',
          },
        ],
      },
    });
    assert.equal(classifyRow(row), 'blocked');
  });

  it('marks a provider scope not_benchmarked when harness errors dominate', () => {
    const rows = [
      makeRow({ allFailed: true, sampleErrorMessage: 'requires at least $10 in paid balance' }),
      makeRow({ allFailed: true, sampleErrorMessage: 'requires at least $10 in paid balance' }),
      makeRow(),
    ];
    assert.equal(providerScopeStatus(rows), 'not_benchmarked');
    assert.equal(providerScopeStatus([makeRow()]), 'benchmarked');
    assert.equal(providerScopeStatus([]), 'no_data');
  });
});

// ---------------------------------------------------------------------------
// latency extraction (rules 3.1, 3.2)

describe('rowLatencyMs', () => {
  it('uses the aggregate median when a distribution exists', () => {
    assert.equal(rowLatencyMs(sampledRow(), 'sessionReady'), 1500);
  });

  it('falls back to the single successful iteration when aggregates are null', () => {
    assert.equal(rowLatencyMs(makeRow(), 'sessionReady'), 1000);
  });

  it('returns null; never 0; for allFailed rows even when timings were recorded', () => {
    const row = makeRow({
      allFailed: true,
      failureRate: 1,
      firstBatch: {
        isIsolatedColdStart: true,
        iterations: [
          {
            sessionReadyMs: 1234,
            navigationMs: 1,
            fullRoundTripMs: 1,
            failed: true,
            blocked: false,
            errorMessage: 'timeout',
          },
        ],
      },
    });
    assert.equal(rowLatencyMs(row, 'sessionReady'), null);
  });

  it('ignores failed and blocked iterations in the fallback', () => {
    const row = makeRow({
      firstBatch: {
        isIsolatedColdStart: true,
        iterations: [
          {
            sessionReadyMs: 999,
            navigationMs: null,
            fullRoundTripMs: null,
            failed: true,
            blocked: false,
            errorMessage: 'x',
          },
          {
            sessionReadyMs: 1111,
            navigationMs: null,
            fullRoundTripMs: null,
            failed: false,
            blocked: false,
            errorMessage: null,
          },
        ],
      },
    });
    assert.equal(rowLatencyMs(row, 'sessionReady'), 1111);
  });
});

// ---------------------------------------------------------------------------
// cell computation

describe('computeCell', () => {
  it('computes metrics over well-sampled rows and is not provisional', () => {
    const rows = [
      sampledRow({ target: 'a', bypassRate: 1 }),
      sampledRow({ target: 'b', bypassRate: 0.5 }),
      sampledRow({ target: 'c', fullRoundTrip: stats(4000, 250) }),
      sampledRow({ target: 'd' }),
      sampledRow({ target: 'e' }),
    ];
    const cell = computeCell('example', 'baseline', 1, null, rows);
    assert.equal(cell.status, 'benchmarked');
    assert.ok(Math.abs(cell.bypassRate.value! - (1 + 0.5 + 1 + 1 + 1) / 5) < 0.005);
    assert.equal(cell.fullRoundTripMs.value, 3000);
    assert.equal(cell.sampleProvisional, false);
    assert.equal(cell.thinTargets, false);
    assert.equal(cell.sessionReadyMs.n, 45);
    assert.equal(cell.sessionReadyMs.targetCount, 5);
    assert.equal(cell.consistencyMs.value, 250);
  });

  it('flags single-sample cells provisional and uses iteration fallback (mixed sample sizes)', () => {
    const rows = [
      makeRow({ target: 'a' }), // n=1, iteration sessionReady 1000
      sampledRow({ target: 'b' }), // n=9, median 1500
    ];
    const cell = computeCell('example', 'baseline', 1, null, rows);
    // median of [1000, 1500]
    assert.equal(cell.sessionReadyMs.value, 1250);
    assert.equal(cell.maxSampleSize, 9);
    assert.equal(cell.sampleProvisional, false);

    const single = computeCell('example', 'baseline', 1, null, [makeRow(), makeRow({ target: 'b' })]);
    assert.equal(single.sampleProvisional, true);
    assert.equal(single.consistencyMs.value, null); // no distribution, never imputed
  });

  it('excludes allFailed rows from latency but counts them in completion and failure', () => {
    const rows = [
      sampledRow({ target: 'a' }),
      makeRow({
        target: 'b',
        allFailed: true,
        failureRate: 1,
        bypassRate: 0,
        firstBatch: {
          isIsolatedColdStart: true,
          iterations: [
            {
              sessionReadyMs: null,
              navigationMs: null,
              fullRoundTripMs: null,
              failed: true,
              blocked: false,
              errorMessage: 'Navigation timeout of 30000 ms exceeded',
            },
          ],
        },
      }),
    ];
    const cell = computeCell('example', 'baseline', 1, null, rows);
    assert.equal(cell.completionRate.value, 0.5);
    assert.equal(cell.failureRate.value, 0.5);
    assert.equal(cell.sessionReadyMs.targetCount, 1); // allFailed row contributes no latency
    assert.equal(cell.sessionReadyMs.value, 1500);
  });

  it('returns no numbers at all for a not_benchmarked scope (never 0%)', () => {
    const rows = [
      makeRow({
        targetSet: 'protected',
        antibot: 'kasada',
        allFailed: true,
        failureRate: 1,
        bypassRate: 0,
        sampleErrorMessage: 'requires at least $10 in paid balance',
      }),
      makeRow({
        target: 'b',
        targetSet: 'protected',
        antibot: 'akamai',
        allFailed: true,
        failureRate: 1,
        bypassRate: 0,
        sampleErrorMessage: 'requires at least $10 in paid balance',
      }),
    ];
    const cell = computeCell('example', 'protected', 1, null, rows);
    assert.equal(cell.status, 'not_benchmarked');
    assert.match(cell.harnessError!, /paid balance/);
    assert.equal(cell.bypassRate.value, null);
    assert.equal(cell.failureRate.value, null);
    assert.equal(cell.completionRate.value, null);
  });

  it('never averages costAt10MinUsd and takes the median of per-1000 costs', () => {
    const rows = [
      sampledRow({
        target: 'a',
        cost: { costPerSessionUsd: 0.001, costPer1000SessionsUsd: 1, costAt10MinSessionUsd: 0.05 },
      }),
      sampledRow({
        target: 'b',
        cost: { costPerSessionUsd: 0.002, costPer1000SessionsUsd: 2, costAt10MinSessionUsd: 0.05 },
      }),
      sampledRow({
        target: 'c',
        cost: { costPerSessionUsd: 0.009, costPer1000SessionsUsd: 9, costAt10MinSessionUsd: 0.05 },
      }),
    ];
    const cell = computeCell('example', 'baseline', 1, null, rows);
    assert.equal(cell.costAt10MinUsd, 0.05); // the constant, not a mean
    assert.equal(cell.costPer1000Usd.value, 2); // median, robust to the outlier
    assert.equal(cell.costPerSessionUsd, 0.002);
  });

  it('gives a provider with no browser-time charge no hourly price, but keeps its bandwidth cost', () => {
    const cell = computeCell('example', 'baseline', 1, null, [
      sampledRow({ cost: { costPerSessionUsd: 0.003, costPer1000SessionsUsd: 3, costAt10MinSessionUsd: 0 } }),
    ]);
    assert.equal(cell.costAt10MinUsd, null);
    assert.equal(cell.costPer1000Usd.value, 3);
  });

  it('renders null cost as null, never 0 (rule 3.1)', () => {
    const cell = computeCell('example', 'baseline', 1, null, [sampledRow()]);
    assert.equal(cell.costAt10MinUsd, null);
    assert.equal(cell.costPer1000Usd.value, null);
  });

  it('filters by antibot and flags thin target coverage', () => {
    const rows = [
      sampledRow({ targetSet: 'protected', stealthTier: 'full', antibot: 'kasada', target: 'k1' }),
      sampledRow({ targetSet: 'protected', stealthTier: 'full', antibot: 'akamai', target: 'a1' }),
    ];
    const cell = computeCell('example', 'protected', 1, 'kasada', rows);
    assert.equal(cell.rowCount, 1);
    assert.equal(cell.thinTargets, true);
    assert.equal(cell.bypassRate.targetCount, 1);
  });
});

// ---------------------------------------------------------------------------
// degradation

describe('computeDegradation', () => {
  it('computes percent change for round trip and point deltas for rates', () => {
    const rows = [
      sampledRow({ target: 'a', fullRoundTrip: stats(2000), failureRate: 0, bypassRate: 1 }),
      sampledRow({
        target: 'a',
        concurrency: 5,
        fullRoundTrip: stats(3000),
        failureRate: 0.1,
        bypassRate: 0.8,
        firstBatch: {
          isIsolatedColdStart: false,
          iterations: [
            {
              sessionReadyMs: 1,
              navigationMs: 1,
              fullRoundTripMs: 1,
              failed: false,
              blocked: false,
              errorMessage: null,
            },
          ],
        },
      }),
    ];
    const cells = [
      computeCell('example', 'baseline', 1, null, rows),
      computeCell('example', 'baseline', 5, null, rows),
    ];
    const [d] = computeDegradation(cells, ['example'], 'baseline', null);
    assert.ok(Math.abs(d.fullRoundTripPct! - 50) < 0.005);
    assert.ok(Math.abs(d.failureRateDelta! - 10) < 0.005);
    assert.ok(Math.abs(d.bypassRateDelta! - -20) < 0.005);
  });

  it('returns null deltas when either side is missing, never 0', () => {
    const cells = [computeCell('example', 'baseline', 1, null, [sampledRow()])];
    const [d] = computeDegradation(cells, ['example'], 'baseline', null);
    assert.equal(d.fullRoundTripPct, null);
    assert.equal(d.failureRateDelta, null);
  });
});

// ---------------------------------------------------------------------------
// helpers

describe('numeric helpers', () => {
  it('median and mean return null on empty input; never 0', () => {
    assert.equal(median([]), null);
    assert.equal(mean([]), null);
    assert.equal(median([1, 2, 3, 4]), 2.5);
  });
});

// ---------------------------------------------------------------------------
// parsing: baseline rows must have no antibot field

describe('parseRunFile', () => {
  const meta = JSON.stringify({
    type: 'run_metadata',
    track: 'track1',
    timestamp: '2026-08-06T06:37:30.283Z',
    gitSha: 'abc',
    gitDirty: false,
    nodeVersion: 'v22',
    region: 'us-east',
    targetSetSchemaVersions: { baseline: 2, protected: 3 },
    targetSetOverride: null,
    pricingSchemaVersion: 2,
    pricingLastUpdated: '2026-08-05',
    sampleSize: 1,
  });

  it('accepts baseline rows with antibot absent and preserves absence', () => {
    const content = `${meta}\n${JSON.stringify(makeRow())}`;
    const run = parseRunFile('test.jsonl', content);
    assert.equal(run.rows.length, 1);
    assert.equal('antibot' in run.rows[0] && run.rows[0].antibot !== undefined, false);
  });

  it('fails loudly on schema drift', () => {
    const bad = { ...makeRow(), failureRate: 'zero' };
    assert.throws(() => parseRunFile('test.jsonl', `${meta}\n${JSON.stringify(bad)}`), /failed validation/);
  });

  it('rejects files whose first line is not run_metadata', () => {
    assert.throws(
      () => parseRunFile('test.jsonl', `${JSON.stringify(makeRow())}\n${JSON.stringify(makeRow())}`),
      /run_metadata/,
    );
  });
});

// ---------------------------------------------------------------------------
// buildSummary on fixtures

describe('buildSummary', () => {
  it('borrows only full-stealth donor rows and replaces protected controls without mixing origins', () => {
    const local = {
      fileName: 'east.jsonl',
      meta: { region: 'us-east', timestamp: '2026-09-09T00:00:00.000Z' } as RunFile['meta'],
      rows: [
        makeRow(),
        makeRow({ targetSet: 'protected', target: 'control', stealthTier: 'none', antibot: 'akamai', bypassRate: 0 }),
      ],
    };
    const donor = {
      ...local,
      fileName: 'west.jsonl',
      meta: { ...local.meta, region: 'us-west' },
      rows: [
        makeRow({
          region: 'us-west',
          targetSet: 'protected',
          target: 'stealth',
          stealthTier: 'full',
          antibot: 'akamai',
          bypassRate: 1,
        }),
        local.rows[1],
      ],
    };
    const summary = buildRegionalSummary(local, [local, donor]);
    assert.deepEqual(
      summary.rows.map((row) => [row.target, row.runnerRegion]),
      [
        ['target-a', 'us-east'],
        ['stealth', 'us-west'],
      ],
    );
    assert.equal(findCell(summary.cells, 'example', 'protected', 1, null)?.bypassRate.value, 1);
    assert.equal(summary.protectedMeasuredFrom, 'us-west');
    assert.equal(buildRegionalSummary(local, [local]).protectedMeasuredFrom, undefined);
    const mismatched = {
      ...donor,
      meta: {
        ...donor.meta,
        targetSnapshot: {
          month: '2026-09',
          seed: 'other',
          snapshotHash: 'a'.repeat(64),
          corpusVersion: 'b'.repeat(64),
          taxonomyHash: 'c'.repeat(64),
          samplerVersion: 3,
          perCategory: 5,
          categoryCounts: { akamai: 5 },
          targetIds: ['stealth'],
        },
      },
    };
    assert.equal(buildRegionalSummary(local, [local, mismatched]).protectedMeasuredFrom, undefined);
    const localFull = buildRegionalSummary(donor, [donor]);
    assert.deepEqual(
      localFull.rows.map((row) => row.target),
      ['stealth'],
    );
    assert.equal(findCell(localFull.cells, 'example', 'protected', 1, null)?.bypassRate.value, 1);
    assert.equal(localFull.protectedMeasuredFrom, undefined);
  });

  it('ignores multi-page session rows when computing published single-page rankings', () => {
    const single = sampledRow({ provider: 'p1', target: 'target-a' });
    const multi = sampledRow({
      provider: 'p1',
      target: 'multi-page:target-a+target-b+target-c',
      scenario: 'multi-page',
      pagesPerSession: 3,
      pageTargets: ['target-a', 'target-b', 'target-c'],
      fullRoundTrip: stats(9000, 250),
      bypassRate: 0,
    });
    const summary = buildSummary([
      {
        fileName: 'mixed.jsonl',
        meta: { region: 'us-west', timestamp: '2026-10-01T00:00:00.000Z' } as RunFile['meta'],
        rows: [single, multi],
      },
    ]);
    assert.deepEqual(
      summary.rows.map((row) => row.target),
      ['target-a'],
    );
    assert.equal(findCell(summary.cells, 'p1', 'baseline', 1, null)?.fullRoundTripMs.value, 3000);
  });

  it('derives providers, antibot target counts, and pricing coverage from data', () => {
    const rows: ResultRow[] = [
      sampledRow({
        provider: 'p1',
        cost: { costPerSessionUsd: 0.001, costPer1000SessionsUsd: 1, costAt10MinSessionUsd: 0.05 },
      }),
      makeRow({ provider: 'p2' }),
      sampledRow({ provider: 'p1', targetSet: 'protected', stealthTier: 'full', antibot: 'akamai', target: 't1' }),
      sampledRow({
        provider: 'p1',
        providerRegion: 'us-east-1',
        targetSet: 'protected',
        stealthTier: 'full',
        antibot: 'akamai',
        target: 't2',
      }),
    ];
    const run: RunFile = {
      fileName: 'track1-x.jsonl',
      meta: {
        type: 'run_metadata',
        track: 'track1',
        timestamp: '2026-08-06T06:37:30.283Z',
        gitSha: 'abc',
        gitDirty: false,
        nodeVersion: 'v22',
        region: 'us-east',
        targetSetSchemaVersions: { baseline: 2, protected: 3 },
        targetSetOverride: null,
        pricingSchemaVersion: 2,
        pricingLastUpdated: '2026-08-05',
        sampleSize: 1,
      },
      rows,
    };
    const summary = buildSummary([run]);
    assert.deepEqual(summary.providers, ['p1', 'p2']);
    assert.deepEqual(summary.antibots, [{ name: 'akamai', targetCount: 2 }]);
    assert.deepEqual(summary.providersWithPricing, ['p1']);
    assert.equal(summary.history.length, 1);
    assert.equal(summary.rows.find((row) => row.target === 't2')?.runnerRegion, 'us-east');
    assert.equal(summary.rows.find((row) => row.target === 't2')?.providerRegion, 'us-east-1');
    const cell = findCell(summary.cells, 'p1', 'protected', 1, 'akamai');
    assert.equal(cell?.rowCount, 2);
  });

  it('does not treat protected control rows as full-stealth coverage', () => {
    const run = {
      fileName: 'track1-protected-control.jsonl',
      meta: {
        type: 'run_metadata',
        track: 'track1',
        timestamp: '2026-08-06T06:37:30.283Z',
        gitSha: 'abc',
        gitDirty: false,
        nodeVersion: 'v22',
        region: 'us-east',
        targetSetSchemaVersions: { protected: 3 },
        targetSetOverride: 'protected',
        pricingSchemaVersion: 2,
        pricingLastUpdated: '2026-08-05',
        sampleSize: 1,
      },
      rows: [makeRow({ targetSet: 'protected', stealthTier: 'none', antibot: 'akamai' })],
    } satisfies RunFile;

    const controlSummary = buildSummary([run]);
    assert.equal(controlSummary.targetCounts.protected, 1);
    assert.equal(hasFullStealthCoverage(controlSummary), false);

    const fullSummary = buildSummary([
      { ...run, rows: [makeRow({ targetSet: 'protected', stealthTier: 'full', antibot: 'akamai' })] },
    ]);
    assert.equal(hasFullStealthCoverage(fullSummary), true);
  });
});

// ---------------------------------------------------------------------------
// markdown summary carries real data with qualifiers intact

describe('buildMarkdownSummary', () => {
  it('includes result rows, the antibot matrix, and qualifier vocabulary', async () => {
    const { buildMarkdownSummary } = await import('./markdown');
    const rows = ['steel', 'example'].flatMap((provider) => [
      sampledRow({ provider, target: 'baseline', concurrency: 1 }),
      sampledRow({
        provider,
        target: 'baseline',
        concurrency: 5,
        firstBatch: { isIsolatedColdStart: false, iterations: makeRow().firstBatch.iterations },
      }),
      sampledRow({
        provider,
        target: 'protected',
        targetSet: 'protected',
        stealthTier: 'full',
        antibot: 'akamai',
        concurrency: 1,
      }),
      sampledRow({
        provider,
        target: 'protected',
        targetSet: 'protected',
        stealthTier: 'full',
        antibot: 'akamai',
        concurrency: 5,
        firstBatch: { isIsolatedColdStart: false, iterations: makeRow().firstBatch.iterations },
      }),
    ]);
    const run: RunFile = {
      fileName: 'fixture.jsonl',
      meta: {
        type: 'run_metadata',
        track: 'track1',
        timestamp: '2026-10-01T00:00:00.000Z',
        gitSha: 'fixture',
        gitDirty: false,
        nodeVersion: 'v24.20.0',
        region: 'us-west',
        targetSetSchemaVersions: { baseline: 2, protected: 4 },
        targetSetOverride: null,
        pricingSchemaVersion: 2,
        pricingLastUpdated: '2026-10-01',
        sampleSize: 9,
      },
      rows,
    };
    run.meta.measurementSources = [null, 'known-source-sha'].map((gitSha, index) => ({
      filename: `source-${index}.jsonl`,
      timestamp: run.meta.timestamp,
      gitSha,
      gitDirty: false,
      reviewedSnapshotOnly: false,
      providers: ['steel'],
    }));
    const summary = buildSummary([run]);
    const md = buildMarkdownSummary(
      summary,
      { targetSet: 'protected', concurrency: 1, antibot: null, comparableOnly: true },
      'defaults',
      'https://example.test/',
    );
    assert.match(md, /### Mean bypass rate \(protected targets\)/);
    assert.match(md, /### Navigation time \(ms\)/);
    assert.ok(md.indexOf('## Speed (baseline') < md.indexOf('## Reliability'));
    assert.match(md, /\| Steel \|/); // present in the table
    assert.match(md, /## Antibot matrix/);
    assert.match(md, /## Degradation under load/);
    assert.doesNotMatch(md, /Pareto frontier/);
    assert.match(md, /## FAQ/);
    assert.match(md, /`†` not benchmarked/);
    assert.match(md, /stealth add-ons/);
    assert.match(md, /Source: source-0.jsonl, .*commit unknown, providers steel/);
    assert.match(md, /Source: source-1.jsonl, .*commit known-source-sha, providers steel/);
    assert.doesNotMatch(md, /commit null/);
  });
});

describe('repriceRun', () => {
  const pricing = {
    lastUpdated: '2026-11-02',
    schemaVersion: 2,
    plans: {},
    assumedPlan: {},
    source: {},
    stealth: {},
    sessionBilling: {},
    projectionNotes: {},
    entries: {
      measured: { rate_usd_per_hour: 0, assumed_plan: 'Plan', stealth: { proxy: { usd_per_gb: 10 } } },
      unmeasured: { rate_usd_per_hour: 0, assumed_plan: 'Plan', stealth: { proxy: { usd_per_gb: 5 } } },
    },
  } as PricingInfo;
  const full = (provider: string, target: string, proxyBytesTransferred: number | null) =>
    sampledRow({ provider, target, stealthTier: 'full', targetSet: 'protected', proxyBytesTransferred });
  const run = (rows: ResultRow[]) =>
    ({ meta: { region: 'us-east', timestamp: '2026-10-01T00:00:00.000Z' }, rows, fileName: 'f' }) as RunFile;

  it('prices measured rows from their own bytes and leaves them unflagged', () => {
    const [row] = repriceRun(run([full('measured', 'a', 2e9)]), pricing).rows;
    assert.equal(row.cost?.costPerSessionUsd, 20);
    const cell = computeCell('measured', 'protected', 1, null, [row]);
    assert.equal(cell.costEstimated, false);
  });

  it('prices an unmeasured full-stealth row from the median of peers on the same target, flagged estimated', () => {
    const rows = repriceRun(
      run([
        full('measured', 'a', 1e9),
        full('other', 'a', 3e9),
        full('third', 'a', 2e9),
        full('measured', 'b', 9e9),
        full('unmeasured', 'a', null),
      ]),
      pricing,
    ).rows;
    const row = rows.find((r) => r.provider === 'unmeasured')!;
    assert.equal(row.cost?.costPerSessionUsd, 2 * 5); // median 2 GB on target a, not b's 9 GB
    const cell = computeCell('unmeasured', 'protected', 1, null, [row]);
    assert.equal(cell.costEstimated, true);
    assert.equal(cell.costPerSessionUsd, 10);
  });

  it("excludes the provider's own rows and all-blocked rows from the peer pool", () => {
    const rows = repriceRun(
      run([
        // Target a: its own measurement at another concurrency is not a peer (would make the median 5.5 GB).
        { ...full('unmeasured', 'a', 9e9), concurrency: 5 },
        full('measured', 'a', 2e9),
        full('unmeasured', 'a', null),
        // Target b: a fully blocked row only loaded a challenge page (would make the median ~1 GB).
        { ...full('other', 'b', 1e6), allFailed: true },
        full('measured', 'b', 2e9),
        full('unmeasured', 'b', null),
      ]),
      pricing,
    ).rows;
    const estimated = rows.filter((r) => r.provider === 'unmeasured' && r.proxyBytesTransferred == null);
    assert.deepEqual(
      estimated.map((r) => r.cost?.costPerSessionUsd),
      [2 * 5, 2 * 5],
    );
  });

  it('prices each row under every purchasable plan for the projector', () => {
    const steelLike = {
      ...pricing,
      entries: {
        measured: {
          rate_usd_per_hour: { Launch: 0.1, Scale: 0.08 },
          assumed_plan: 'Launch',
          stealth: { proxy: { usd_per_gb: { Launch: 10, Scale: 6 } } },
          plans: [
            { name: 'Launch', monthly_usd: 0 },
            { name: 'Scale', monthly_usd: 250 },
            { name: 'Old', monthly_usd: 29, legacy: true },
          ],
        },
      },
    } as unknown as PricingInfo;
    const [row] = repriceRun(run([full('measured', 'a', 1e9)]), steelLike).rows;
    const cell = computeCell('measured', 'protected', 1, null, [row]);
    assert.deepEqual(Object.keys(cell.costPerSessionByPlanUsd).sort(), ['Launch', 'Scale']);
    assert.ok(cell.costPerSessionByPlanUsd.Scale.usd < cell.costPerSessionByPlanUsd.Launch.usd);
    // The proxy part is broken out so a proxy-only allowance can apply to it.
    assert.ok(cell.costPerSessionByPlanUsd.Launch.addOnUsd > 0);
  });

  it('prices per-1,000 projections at the 60-second minimum but keeps per-session cost at the measured length', () => {
    const perHour = {
      ...pricing,
      entries: { measured: { rate_usd_per_hour: 3.6, assumed_plan: 'Plan', stealth: {} } },
    } as unknown as PricingInfo;
    // A 3-second measured session at $3.60/hr.
    const row = { ...sampledRow({ provider: 'measured', target: 'a' }), fullRoundTrip: stats(3000, 0) } as ResultRow;
    const [priced] = repriceRun(run([row]), perHour).rows;
    assert.ok(Math.abs(priced.cost!.costPerSessionUsd - 0.003) < 1e-12);
    assert.ok(Math.abs(priced.cost!.costPer1000SessionsUsd - 0.06 * 1000) < 1e-9);
  });

  it('leaves an unmeasured row unpriced when no peer measured its target', () => {
    const [, row] = repriceRun(run([full('measured', 'a', 1e9), full('unmeasured', 'b', null)]), pricing).rows;
    assert.equal(row.cost, null);
  });
});

describe('medianByPlan', () => {
  const priced = (time: number, addOn: number) =>
    ({ ...sampledRow(), costByPlan: { Plan: { usd: time + addOn, addOnUsd: addOn } } }) as unknown as ResultRow;

  it('takes the browser-time and add-on medians separately for an even number of rows', () => {
    // Time parts 1, 2, 3, 10 and add-ons 0, 4, 6, 8: medians 2.5 and 5, so the total is 7.5.
    const { Plan } = medianByPlan([priced(1, 8), priced(2, 0), priced(3, 6), priced(10, 4)]);
    assert.equal(Plan.addOnUsd, 5);
    assert.equal(Plan.usd - Plan.addOnUsd, 2.5);
    assert.equal(Plan.usd, 7.5);
  });

  it('keeps time and add-ons apart when the middle rows tie on total but split it differently', () => {
    // Totals 4, 10, 10, 30: a median total of 10 would leave 10 - 1.5 = 8.5 of browser time. The browser-time
    // parts are 2, 1, 9, 30, whose median is 5.5.
    const { Plan } = medianByPlan([priced(2, 2), priced(1, 9), priced(9, 1), priced(30, 0)]);
    assert.equal(Plan.addOnUsd, 1.5);
    assert.equal(Plan.usd - Plan.addOnUsd, 5.5);
    assert.equal(Plan.usd, 7);
  });
});
