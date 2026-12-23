import type { Cell, Concurrency, Summary, TargetSet } from './aggregate';
import { buildSummary, computeCell, findCell } from './aggregate';
import { fmtDurationMs, fmtPct, fmtUsdPerHour, providerName } from './format';
import type { RunFile } from '../../../shared/results-schema';

export type ProviderMetricId = 'bypass' | 'speed' | 'failure' | 'price';

interface MetricSpec {
  id: ProviderMetricId;
  label: string;
  shortLabel: string;
  description: string;
  targetSet: TargetSet;
  concurrency: Concurrency;
  direction: 'higher' | 'lower';
  value: (cell: Cell) => number | null;
  format: (value: number) => string;
}

const METRIC_SPECS: MetricSpec[] = [
  {
    id: 'bypass',
    label: 'Protected-site bypass rate',
    shortLabel: 'Stealth',
    description: 'Mean bypass rate across protected targets at concurrency 1',
    targetSet: 'protected',
    concurrency: 1,
    direction: 'higher',
    value: (cell) => cell.bypassRate.value,
    format: (value) => fmtPct(value, 1),
  },
  {
    id: 'speed',
    label: 'Median full round trip',
    shortLabel: 'Speed',
    description: 'End-to-end time on baseline targets at concurrency 1',
    targetSet: 'baseline',
    concurrency: 1,
    direction: 'lower',
    value: (cell) => cell.fullRoundTripMs.value,
    format: fmtDurationMs,
  },
  {
    id: 'failure',
    label: 'Infrastructure failure rate',
    shortLabel: 'Reliability',
    description: 'Mean infrastructure failure rate on baseline targets',
    targetSet: 'baseline',
    concurrency: 1,
    direction: 'lower',
    value: (cell) => cell.failureRate.value,
    format: (value) => fmtPct(value, 1),
  },
  {
    id: 'price',
    label: 'Standard browser list price',
    shortLabel: 'Price',
    description: 'Published price per browser hour, excluding stealth add-ons',
    targetSet: 'baseline',
    concurrency: 1,
    direction: 'lower',
    value: (cell) => cell.costAt10MinUsd,
    format: (value) => `${fmtUsdPerHour(value)} / hr`,
  },
];

export interface ProviderMetric {
  id: ProviderMetricId;
  label: string;
  shortLabel: string;
  description: string;
  direction: 'higher' | 'lower';
  value: number | null;
  formatted: string;
  rank: number | null;
  total: number;
  tied: boolean;
  provisional: boolean;
  leader: { provider: string; value: number; formatted: string } | null;
}

/** Every provider that has appeared in a published run, ordered by slug. */
export function providersAcrossRuns(runs: RunFile[]): string[] {
  return [...new Set(runs.flatMap((run) => run.rows.map((row) => row.provider)))].sort();
}

/** Published runs containing a provider, preserving the input run order. */
export function runsForProvider(runs: RunFile[], provider: string): RunFile[] {
  return runs.filter((run) => run.rows.some((row) => row.provider === provider));
}

/**
 * Runs a provider page may show: anchored on the newest full-coverage (protected) run containing the
 * provider, then restricted to that run's origin — latency history must never trend across regions.
 * Falls back to the provider's newest run when no protected run exists.
 */
export function providerPageRuns(runs: RunFile[], provider: string): RunFile[] {
  const withProvider = runsForProvider(runs, provider);
  const fullCoverage = withProvider.filter((run) => run.rows.some((row) => row.targetSet === 'protected'));
  const pool = fullCoverage.length ? fullCoverage : withProvider;
  return pool.filter((run) => run.meta.region === pool[0]?.meta.region);
}

export interface ProviderRegionLatency {
  region: string;
  timestamp: string;
  providerDestination: string | null;
  sessionReadyMs: number | null;
  fullRoundTripMs: number | null;
  provisional: boolean;
}

/**
 * Baseline latency per runner origin from the anchor run's version (calendar month), the anchor's
 * origin first. Origins are juxtaposed for side-by-side display, never ranked or pooled.
 */
export function providerRegionLatencies(runs: RunFile[], provider: string, anchor: RunFile): ProviderRegionLatency[] {
  const month = anchor.meta.timestamp.slice(0, 7);
  const regionRuns: RunFile[] = [];
  for (const run of runs) {
    if (run.meta.timestamp.slice(0, 7) !== month) continue;
    if (
      computeCell(
        provider,
        'baseline',
        1,
        null,
        run.rows.filter((row) => row.scenario !== 'multi-page'),
      ).status !== 'benchmarked'
    )
      continue;
    if (!regionRuns.some((entry) => entry.meta.region === run.meta.region)) regionRuns.push(run);
  }
  return regionRuns
    .sort((a, b) => {
      if (a.meta.region === anchor.meta.region) return -1;
      if (b.meta.region === anchor.meta.region) return 1;
      return a.meta.region.localeCompare(b.meta.region);
    })
    .map((run) => {
      const cell = findCell(buildSummary([run]).cells, provider, 'baseline', 1, null);
      const rows = run.rows.filter((row) => row.provider === provider && row.scenario !== 'multi-page');
      const endpoints = [
        ...new Set(rows.flatMap((row) => (row.browserlessWsEndpoint ? [row.browserlessWsEndpoint] : []))),
      ];
      const providerRegions = [...new Set(rows.flatMap((row) => (row.providerRegion ? [row.providerRegion] : [])))];
      return {
        region: run.meta.region,
        timestamp:
          run.meta.measurementSources?.find((source) => source.providers.includes(provider))?.timestamp ??
          run.meta.timestamp,
        providerDestination: endpoints.join(', ') || providerRegions.join(', ') || null,
        sessionReadyMs: cell?.status === 'benchmarked' ? cell.sessionReadyMs.value : null,
        fullRoundTripMs: cell?.status === 'benchmarked' ? cell.fullRoundTripMs.value : null,
        provisional: cell?.sampleProvisional ?? false,
      };
    });
}

function rankedValues(summary: Summary, spec: MetricSpec): { provider: string; value: number }[] {
  const values = summary.providers.flatMap((provider) => {
    const cell = findCell(summary.cells, provider, spec.targetSet, spec.concurrency, null);
    const value = cell?.status === 'benchmarked' ? spec.value(cell) : null;
    return value == null ? [] : [{ provider, value }];
  });
  return values.sort((a, b) =>
    spec.direction === 'higher'
      ? b.value - a.value || a.provider.localeCompare(b.provider)
      : a.value - b.value || a.provider.localeCompare(b.provider),
  );
}

export function providerMetrics(summary: Summary, provider: string): ProviderMetric[] {
  return METRIC_SPECS.map((spec) => {
    const cell = findCell(summary.cells, provider, spec.targetSet, spec.concurrency, null);
    const value = cell?.status === 'benchmarked' ? spec.value(cell) : null;
    const ranked = rankedValues(summary, spec);
    const rank = value == null ? null : ranked.findIndex((entry) => entry.value === value) + 1;
    const tied = value != null && ranked.filter((entry) => entry.value === value).length > 1;
    const leader = ranked[0] ?? null;
    return {
      id: spec.id,
      label: spec.label,
      shortLabel: spec.shortLabel,
      description: spec.description,
      direction: spec.direction,
      value,
      formatted: value == null ? '--' : spec.format(value),
      rank,
      total: ranked.length,
      tied,
      // Published list prices do not become provisional when benchmark samples are thin.
      provisional: spec.id === 'price' ? false : (cell?.sampleProvisional ?? false),
      leader: leader ? { ...leader, formatted: spec.format(leader.value) } : null,
    };
  });
}

export interface AntibotMetric {
  slug: string;
  targetCount: number;
  value: number | null;
  rank: number | null;
  total: number;
  tied: boolean;
  provisional: boolean;
}

export function providerAntibotMetrics(summary: Summary, provider: string): AntibotMetric[] {
  return summary.antibots.map(({ name, targetCount }) => {
    const ranked = summary.providers
      .flatMap((candidate) => {
        const cell = findCell(summary.cells, candidate, 'protected', 1, name);
        const value = cell?.status === 'benchmarked' ? cell.bypassRate.value : null;
        return value == null ? [] : [{ provider: candidate, value }];
      })
      .sort((a, b) => b.value - a.value || a.provider.localeCompare(b.provider));
    const cell = findCell(summary.cells, provider, 'protected', 1, name);
    const value = cell?.status === 'benchmarked' ? cell.bypassRate.value : null;
    return {
      slug: name,
      targetCount,
      value,
      rank: value == null ? null : ranked.findIndex((entry) => entry.value === value) + 1,
      total: ranked.length,
      tied: value != null && ranked.filter((entry) => entry.value === value).length > 1,
      provisional: cell?.sampleProvisional ?? false,
    };
  });
}

function metricClause(metric: ProviderMetric): string | null {
  if (metric.value == null || metric.rank == null) return null;
  const rank = `${metric.tied ? 'tied at ' : ''}#${metric.rank} of ${metric.total}`;
  switch (metric.id) {
    case 'bypass':
      return `${metric.formatted} protected-site bypass (${rank})`;
    case 'speed':
      return `${metric.formatted} median full round trip (${rank})`;
    case 'failure':
      return `${metric.formatted} infrastructure failure rate (${rank})`;
    case 'price':
      return `${metric.formatted} published browser price (${rank})`;
  }
}

export function providerComparisonSummary(
  summary: Summary,
  provider: string,
  runLabel = 'latest published run',
): string {
  const clauses = providerMetrics(summary, provider)
    .map(metricClause)
    .filter((clause): clause is string => clause != null);
  const name = providerName(provider);
  if (clauses.length === 0) return `${name} has no comparable measurements in the ${runLabel}.`;
  const joined = clauses.length === 1 ? clauses[0] : `${clauses.slice(0, -1).join(', ')}, and ${clauses.at(-1)}`;
  return `In the ${runLabel}, ${name} recorded ${joined}. Rankings compare only providers with a measured value for that metric.`;
}

export interface ProviderFaqItem {
  question: string;
  answer: string;
}

export function providerFaq(summary: Summary, provider: string): ProviderFaqItem[] {
  const name = providerName(provider);
  const metrics = Object.fromEntries(providerMetrics(summary, provider).map((metric) => [metric.id, metric])) as Record<
    ProviderMetricId,
    ProviderMetric
  >;
  const rankText = (metric: ProviderMetric) =>
    metric.rank == null
      ? 'has no comparable rank'
      : `${metric.tied ? 'is tied at' : 'ranks'} #${metric.rank} of ${metric.total}`;
  return [
    {
      question: `How well does ${name} bypass protected sites?`,
      answer:
        metrics.bypass.value == null
          ? `${name} has no measured protected-site bypass rate in the latest run.`
          : `${name} achieved a mean bypass rate of ${metrics.bypass.formatted} across the protected targets at concurrency 1 and ${rankText(metrics.bypass)} among providers with measured results.`,
    },
    {
      question: `How fast is ${name}?`,
      answer:
        metrics.speed.value == null
          ? `${name} has no measured baseline full-round-trip time in the latest run.`
          : `${name}'s median full round trip was ${metrics.speed.formatted} on baseline targets at concurrency 1; it ${rankText(metrics.speed)} for this lower-is-better metric.`,
    },
    {
      question: `How reliable is ${name}?`,
      answer:
        metrics.failure.value == null
          ? `${name} has no measured infrastructure failure rate in the latest run.`
          : `${name}'s mean infrastructure failure rate was ${metrics.failure.formatted} on baseline targets, where it ${rankText(metrics.failure)}. Antibot blocks are tracked separately and do not count as infrastructure failures.`,
    },
    {
      question: `How much does ${name} cost?`,
      answer:
        metrics.price.value == null
          ? `${name} has no comparable published hourly browser price in the benchmark pricing snapshot.`
          : `${name}'s published standard browser price is ${metrics.price.formatted} on the benchmarked plan, where it ${rankText(metrics.price)} by price. This base rate excludes residential proxy bandwidth and CAPTCHA-solving add-ons.`,
    },
  ];
}
