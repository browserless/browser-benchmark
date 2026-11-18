import type { Cell, Concurrency, Summary, TargetSet } from './aggregate';
import { findCell } from './aggregate';

/**
 * Pure view-selection helpers: cells + filter state → chart-ready data.
 * No rendering concerns; the components stay dumb.
 */

export type ConcSelection = '1' | '5' | 'both';

/** "compare" renders baseline (no stealth) and protected (stealth) side by side. */
export type TargetSetSelection = TargetSet | 'compare';

export interface GlobalFilters {
  /** null = per-section default (protected for reliability, baseline for speed/cost). */
  targetSet: TargetSetSelection | null;
  concurrency: ConcSelection;
  /** null = all antibot vendors. */
  antibot: string | null;
  comparableOnly: boolean;
}

/**
 * Snapshots without full-stealth rows cannot satisfy protected or target-set
 * comparison selections. Keep every shared chart on the comparable baseline
 * path instead of presenting protected control rows as stealth results.
 */
export function resolveTargetSetSelection(
  requested: TargetSetSelection | null,
  hasFullStealthCoverage: boolean,
): TargetSetSelection | null {
  if (!hasFullStealthCoverage && requested !== 'baseline') return 'baseline';
  return requested;
}

export interface MetricAccessor {
  value: (c: Cell) => number | null;
  bandLo?: (c: Cell) => number | null;
  bandHi?: (c: Cell) => number | null;
  n: (c: Cell) => number;
  targetCount: (c: Cell) => number;
}

export interface ChartDatum {
  provider: string;
  value: number | null;
  bandLo: number | null;
  bandHi: number | null;
  value2?: number | null;
  bandLo2?: number | null;
  bandHi2?: number | null;
  n: number;
  n2?: number;
  targetCount: number;
  provisional: boolean;
  thinTargets: boolean;
}

export interface ChartSelection {
  data: ChartDatum[];
  excluded: { provider: string; reason: string }[];
  notBenchmarked: { provider: string; reason: string }[];
  /** Present only when at least one provider is omitted from the chart. */
  coverage?: string;
  coverageDetail?: string;
  compare: boolean;
}

export function resolveAntibot(targetSet: TargetSet, antibot: string | null): string | null {
  // Baseline rows carry no antibot field; the filter cannot apply there.
  return targetSet === 'protected' ? antibot : null;
}

export function selectChart(
  summary: Summary,
  targetSetSel: TargetSetSelection,
  conc: ConcSelection,
  antibot: string | null,
  comparableOnly: boolean,
  metric: MetricAccessor,
): ChartSelection {
  // Target-set compare pairs baseline vs protected at one concurrency level;
  // the antibot filter cannot apply (baseline rows carry none) and concurrency
  // compare is superseded. The two modes never blend into a single average.
  const tsCompare = targetSetSel === 'compare';
  const targetSet: TargetSet = targetSetSel === 'protected' ? 'protected' : 'baseline';
  const ab = tsCompare ? null : resolveAntibot(targetSet, antibot);
  const compare = tsCompare || conc === 'both';
  const primaryConc: Concurrency = conc === '5' ? 5 : 1;

  const data: ChartDatum[] = [];
  const excluded: { provider: string; reason: string }[] = [];
  const notBenchmarked: { provider: string; reason: string }[] = [];

  for (const provider of summary.providers) {
    const cell = findCell(summary.cells, provider, targetSet, primaryConc, ab);
    if (!cell || cell.status === 'no_data') continue;
    if (cell.status === 'not_benchmarked') {
      notBenchmarked.push({ provider, reason: cell.harnessError ?? 'harness error' });
      continue;
    }
    if (comparableOnly && cell.sampleProvisional) {
      excluded.push({
        provider,
        reason: 'single-sample observations only; no distribution to compare',
      });
      continue;
    }
    const datum: ChartDatum = {
      provider,
      value: metric.value(cell),
      bandLo: metric.bandLo?.(cell) ?? null,
      bandHi: metric.bandHi?.(cell) ?? null,
      n: metric.n(cell),
      targetCount: metric.targetCount(cell),
      provisional: cell.sampleProvisional,
      thinTargets: cell.thinTargets,
    };
    if (compare) {
      const second = tsCompare
        ? findCell(summary.cells, provider, 'protected', primaryConc, null)
        : findCell(summary.cells, provider, targetSet, 5, ab);
      if (second && second.status === 'benchmarked' && !(comparableOnly && second.sampleProvisional)) {
        datum.value2 = metric.value(second);
        datum.bandLo2 = metric.bandLo?.(second) ?? null;
        datum.bandHi2 = metric.bandHi?.(second) ?? null;
        datum.n2 = metric.n(second);
      }
    }
    data.push(datum);
  }

  const total = summary.providers.length;
  const shown = data.filter((d) => d.value != null).length;
  const parts: string[] = [];
  if (excluded.length > 0) parts.push(`${excluded.length} excluded by “comparable samples only” (single-sample data)`);
  if (notBenchmarked.length > 0) parts.push(`${notBenchmarked.length} not benchmarked (configuration failure)`);
  const noMeasure = data.length - shown;
  if (noMeasure > 0) parts.push(`${noMeasure} with no measured value for this metric`);

  return {
    data,
    excluded,
    notBenchmarked,
    compare,
    coverage: shown < total ? `${shown} of ${total} providers shown` : undefined,
    coverageDetail: parts.length ? parts.join(' · ') : undefined,
  };
}

// Metric accessors -----------------------------------------------------------

export const METRICS = {
  bypassRate: {
    value: (c: Cell) => c.bypassRate.value,
    n: (c: Cell) => c.bypassRate.n,
    targetCount: (c: Cell) => c.bypassRate.targetCount,
  },
  failureRate: {
    value: (c: Cell) => c.failureRate.value,
    n: (c: Cell) => c.failureRate.n,
    targetCount: (c: Cell) => c.failureRate.targetCount,
  },
  completionRate: {
    value: (c: Cell) => c.completionRate.value,
    n: (c: Cell) => c.completionRate.n,
    targetCount: (c: Cell) => c.completionRate.targetCount,
  },
  sessionReady: {
    value: (c: Cell) => c.sessionReadyMs.value,
    bandLo: (c: Cell) => c.sessionReadyMs.bandLoMs,
    bandHi: (c: Cell) => c.sessionReadyMs.bandHiMs,
    n: (c: Cell) => c.sessionReadyMs.n,
    targetCount: (c: Cell) => c.sessionReadyMs.targetCount,
  },
  navigation: {
    value: (c: Cell) => c.navigationMs.value,
    bandLo: (c: Cell) => c.navigationMs.bandLoMs,
    bandHi: (c: Cell) => c.navigationMs.bandHiMs,
    n: (c: Cell) => c.navigationMs.n,
    targetCount: (c: Cell) => c.navigationMs.targetCount,
  },
  fullRoundTrip: {
    value: (c: Cell) => c.fullRoundTripMs.value,
    bandLo: (c: Cell) => c.fullRoundTripMs.bandLoMs,
    bandHi: (c: Cell) => c.fullRoundTripMs.bandHiMs,
    n: (c: Cell) => c.fullRoundTripMs.n,
    targetCount: (c: Cell) => c.fullRoundTripMs.targetCount,
  },
  consistency: {
    value: (c: Cell) => c.consistencyMs.value,
    n: (c: Cell) => c.consistencyMs.n,
    targetCount: (c: Cell) => c.consistencyMs.targetCount,
  },
  costAtScale: {
    value: (c: Cell) => c.costAt10MinUsd,
    n: (c: Cell) => c.costPer1000Usd.n,
    targetCount: (c: Cell) => c.costPer1000Usd.targetCount,
  },
  costAsMeasured: {
    value: (c: Cell) => c.costPer1000Usd.value,
    n: (c: Cell) => c.costPer1000Usd.n,
    targetCount: (c: Cell) => c.costPer1000Usd.targetCount,
  },
} satisfies Record<string, MetricAccessor>;
