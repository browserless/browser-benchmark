import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Cell, Summary, TargetSet } from './aggregate';
import {
  providerAntibotMetrics,
  providerComparisonSummary,
  providerFaq,
  providerMetrics,
  providerPageRuns,
  providerRegionLatencies,
  providersAcrossRuns,
  runsForProvider,
} from './provider-profile';
import type { RunFile } from '../../../shared/results-schema';
import { track1MetadataFixture, track1RowFixture } from '../../../shared/test-fixtures';

function cell(
  provider: string,
  targetSet: TargetSet,
  values: { bypass: number; speed: number; failure: number; cost: number; antibot?: string | null },
): Cell {
  return {
    provider,
    targetSet,
    concurrency: 1,
    antibot: values.antibot ?? null,
    status: 'benchmarked',
    sampleProvisional: false,
    bypassRate: { value: values.bypass, n: 10, targetCount: 5 },
    failureRate: { value: values.failure, n: 10, targetCount: 5 },
    fullRoundTripMs: { value: values.speed, n: 10, targetCount: 5 },
    costAt10MinUsd: values.cost,
  } as Cell;
}

function fixture(): Summary {
  const values = {
    alpha: { bypass: 0.8, speed: 1_000, failure: 0.02, cost: 0.02 },
    beta: { bypass: 0.9, speed: 2_000, failure: 0.01, cost: 0.01 },
    gamma: { bypass: 0.8, speed: 3_000, failure: 0.03, cost: 0.03 },
  };
  return {
    providers: Object.keys(values),
    antibots: [{ name: 'cloudflare', targetCount: 5 }],
    cells: Object.entries(values).flatMap(([provider, metrics]) => [
      cell(provider, 'baseline', metrics),
      cell(provider, 'protected', metrics),
      cell(provider, 'protected', { ...metrics, antibot: 'cloudflare' }),
    ]),
  } as Summary;
}

function run(fileName: string, providers: string[]): RunFile {
  return {
    fileName,
    meta: {} as RunFile['meta'],
    rows: providers.map((provider) => ({ provider }) as RunFile['rows'][number]),
  };
}

function regionRun(
  fileName: string,
  region: string,
  targetSets: TargetSet[],
  providers: string[],
  timestamp = '2026-09-05T00:00:00.000Z',
): RunFile {
  return {
    fileName,
    meta: { region, timestamp } as RunFile['meta'],
    rows: providers.flatMap((provider) =>
      targetSets.map(
        (targetSet) =>
          ({
            provider,
            targetSet,
            concurrency: 1,
            firstBatch: { isIsolatedColdStart: true, iterations: [] },
          }) as unknown as RunFile['rows'][number],
      ),
    ),
  };
}

describe('provider profile metrics', () => {
  it('does not let a newer protected-only run hide measured regional baseline latency', () => {
    const baseline: RunFile = {
      fileName: 'baseline.jsonl',
      meta: track1MetadataFixture({ region: 'us-east', timestamp: '2026-10-01T00:00:00.000Z' }),
      rows: [
        track1RowFixture({
          provider: 'browserless',
          region: 'us-east',
          sampleSize: 9,
          sessionReady: { meanMs: 100, medianMs: 100, stdDevMs: 5, minMs: 90, maxMs: 110 },
          navigation: { meanMs: 200, medianMs: 200, stdDevMs: 5, minMs: 190, maxMs: 210 },
          fullRoundTrip: { meanMs: 350, medianMs: 350, stdDevMs: 5, minMs: 340, maxMs: 360 },
        }),
      ],
    };
    const newer = {
      ...baseline,
      fileName: 'protected.jsonl',
      meta: { ...baseline.meta, timestamp: '2026-10-02T00:00:00.000Z' },
      rows: baseline.rows.map((row) => ({ ...row, targetSet: 'protected' as const, stealthTier: 'full' as const })),
    };
    const result = providerRegionLatencies([newer, baseline], 'browserless', baseline);
    assert.equal(result[0].timestamp, '2026-10-01T00:00:00.000Z');
    assert.ok(result[0].sessionReadyMs! > 0);
  });

  it('keeps provider routes for providers that only appear in older runs', () => {
    const runs = [run('new.jsonl', ['alpha', 'beta']), run('old.jsonl', ['alpha', 'legacy'])];

    assert.deepEqual(providersAcrossRuns(runs), ['alpha', 'beta', 'legacy']);
    assert.deepEqual(
      runsForProvider(runs, 'legacy').map((candidate) => candidate.fileName),
      ['old.jsonl'],
    );
    assert.deepEqual(
      runsForProvider(runs, 'alpha').map((candidate) => candidate.fileName),
      ['new.jsonl', 'old.jsonl'],
    );
  });

  it('anchors provider pages on the newest full-coverage run and keeps history single-origin', () => {
    const runs = [
      regionRun('eu.jsonl', 'eu-west', ['baseline'], ['alpha']),
      regionRun('new-west.jsonl', 'us-west', ['baseline', 'protected'], ['alpha']),
      regionRun('old-east.jsonl', 'us-east', ['baseline', 'protected'], ['alpha']),
      regionRun('old-west.jsonl', 'us-west', ['baseline', 'protected'], ['alpha']),
    ];

    assert.deepEqual(
      providerPageRuns(runs, 'alpha').map((candidate) => candidate.fileName),
      ['new-west.jsonl', 'old-west.jsonl'],
    );
  });

  it('lists per-region latency entries from the anchor version only, anchor origin first', () => {
    const anchor = regionRun('west.jsonl', 'us-west', ['baseline', 'protected'], ['alpha'], '2026-09-04T00:00:00.000Z');
    const runs = [
      regionRun('eu.jsonl', 'eu-west', ['baseline'], ['alpha'], '2026-09-10T00:00:00.000Z'),
      regionRun('east.jsonl', 'us-east', ['baseline'], ['alpha'], '2026-09-09T00:00:00.000Z'),
      regionRun('east-old.jsonl', 'us-east', ['baseline'], ['alpha'], '2026-09-08T00:00:00.000Z'),
      regionRun('august.jsonl', 'us-east', ['baseline'], ['alpha'], '2026-08-09T00:00:00.000Z'),
      anchor,
      regionRun('no-alpha.jsonl', 'ap-south', ['baseline'], ['beta'], '2026-09-06T00:00:00.000Z'),
    ];

    assert.deepEqual(
      providerRegionLatencies(runs, 'alpha', anchor).map((entry) => entry.region),
      ['us-west', 'eu-west', 'us-east'],
    );
  });

  it('falls back to the newest origin when no full-coverage run contains the provider', () => {
    const runs = [
      regionRun('eu.jsonl', 'eu-west', ['baseline'], ['alpha']),
      regionRun('east.jsonl', 'us-east', ['baseline'], ['alpha']),
    ];

    assert.deepEqual(
      providerPageRuns(runs, 'alpha').map((candidate) => candidate.fileName),
      ['eu.jsonl'],
    );
  });

  it('ranks higher- and lower-is-better metrics independently', () => {
    const metrics = Object.fromEntries(providerMetrics(fixture(), 'alpha').map((metric) => [metric.id, metric]));

    assert.equal(metrics.bypass.rank, 2);
    assert.equal(metrics.bypass.tied, true);
    assert.equal(metrics.bypass.direction, 'higher');
    assert.equal(metrics.speed.rank, 1);
    assert.equal(metrics.speed.direction, 'lower');
    assert.equal(metrics.failure.rank, 2);
    assert.equal(metrics.price.rank, 2);
  });

  it('does not mark snapshot pricing as provisional when benchmark samples are thin', () => {
    const summary = fixture();
    for (const candidate of summary.cells.filter((candidate) => candidate.provider === 'alpha')) {
      candidate.sampleProvisional = true;
    }

    const metrics = Object.fromEntries(providerMetrics(summary, 'alpha').map((metric) => [metric.id, metric]));

    assert.equal(metrics.bypass.provisional, true);
    assert.equal(metrics.speed.provisional, true);
    assert.equal(metrics.failure.provisional, true);
    assert.equal(metrics.price.provisional, false);
  });

  it('builds a provider-specific comparison summary from measured values', () => {
    const text = providerComparisonSummary(fixture(), 'alpha');

    assert.match(text, /alpha recorded/);
    assert.match(text, /80\.0% protected-site bypass/);
    assert.match(text, /#1 of 3/);
  });

  it('ranks each antibot vendor against the provider cohort', () => {
    const [cloudflare] = providerAntibotMetrics(fixture(), 'alpha');

    assert.equal(cloudflare.slug, 'cloudflare');
    assert.equal(cloudflare.rank, 2);
    assert.equal(cloudflare.tied, true);
    assert.equal(cloudflare.targetCount, 5);
  });

  it('generates visible, provider-specific FAQ answers', () => {
    const faq = providerFaq(fixture(), 'alpha');

    assert.equal(faq.length, 4);
    assert.match(faq[0].question, /alpha/);
    assert.match(faq[0].answer, /80\.0%/);
  });
});
