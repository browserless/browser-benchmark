import type { Cell } from './aggregate';
import { COST_MIN_SESSION_S } from '../config';
import { fmtDurationMs, fmtMs, fmtPct, fmtUsd, fmtUsdPerHour } from './format';

/**
 * Head-to-head rows (§4.12): two providers side by side across all metrics, shared by the homepage
 * comparison and the /compare/ pages. Deltas are absolute values with direction; never a "winner" verdict.
 * Pure: safe to import into client code.
 */

export interface MetricRow {
  label: string;
  unit: string;
  betterIs: 'lower' | 'higher';
  get: (c: Cell) => number | null;
  format: (v: number) => string;
  /** Cost rows: mark the figure `est.` where the cell's cost is estimated. */
  marksEstimate?: boolean;
}

export const HEAD_TO_HEAD_ROWS: MetricRow[] = [
  { label: 'Bypass rate', unit: '', betterIs: 'higher', get: (c) => c.bypassRate.value, format: (v) => fmtPct(v, 1) },
  {
    label: 'Infrastructure failure rate',
    unit: '',
    betterIs: 'lower',
    get: (c) => c.failureRate.value,
    format: (v) => fmtPct(v, 1),
  },
  {
    label: 'Session completion',
    unit: '',
    betterIs: 'higher',
    get: (c) => c.completionRate.value,
    format: (v) => fmtPct(v, 1),
  },
  { label: 'Session ready (median)', unit: 'ms', betterIs: 'lower', get: (c) => c.sessionReadyMs.value, format: fmtMs },
  { label: 'Navigation (median)', unit: 'ms', betterIs: 'lower', get: (c) => c.navigationMs.value, format: fmtMs },
  {
    label: 'Full round trip (median)',
    unit: 'ms',
    betterIs: 'lower',
    get: (c) => c.fullRoundTripMs.value,
    format: fmtMs,
  },
  { label: 'Consistency (σ)', unit: 'ms', betterIs: 'lower', get: (c) => c.consistencyMs.value, format: fmtMs },
  {
    label: 'Cost per standard browser hour (list)',
    unit: 'USD',
    betterIs: 'lower',
    get: (c) => c.costAt10MinUsd,
    format: (v) => fmtUsdPerHour(v),
  },
  {
    label: `Cost per 1k sessions (${COST_MIN_SESSION_S}+ s each)`,
    unit: 'USD',
    betterIs: 'lower',
    get: (c) => c.costPer1000Usd.value,
    format: (v) => fmtUsd(v, 2),
    marksEstimate: true,
  },
];

export function headToHeadCellText(cell: Cell | undefined, row: MetricRow): { text: string; qualified: boolean } {
  if (!cell || cell.status === 'no_data') return { text: '--', qualified: true };
  if (cell.status === 'not_benchmarked') return { text: '†', qualified: true };
  const v = row.get(cell);
  if (v == null) return { text: '--', qualified: true };
  const estimated = row.marksEstimate === true && cell.costEstimated;
  return {
    text: `${row.format(v)}${cell.sampleProvisional ? '*' : ''}${estimated ? ' est.' : ''}`,
    qualified: cell.sampleProvisional || estimated,
  };
}

export interface HeadToHeadComparison {
  a: { text: string; qualified: boolean };
  b: { text: string; qualified: boolean };
  /** Absolute difference with its unit, `identical`, or `--` when either side is not measured. */
  diff: string;
  better: 'a' | 'b' | null;
}

export function compareHeadToHead(
  cellA: Cell | undefined,
  cellB: Cell | undefined,
  row: MetricRow,
): HeadToHeadComparison {
  const va = cellA ? row.get(cellA) : null;
  const vb = cellB ? row.get(cellB) : null;
  const bothBenchmarked = cellA?.status === 'benchmarked' && cellB?.status === 'benchmarked';
  let diff = '--';
  let better: 'a' | 'b' | null = null;
  if (bothBenchmarked && va != null && vb != null && va !== vb) {
    const gap = Math.abs(va - vb);
    // Latency gaps carry their own unit, so a 15 s gap never reads as "15.0s ms".
    diff = row.unit === 'ms' ? fmtDurationMs(gap) : `${row.format(gap)}${row.unit ? ` ${row.unit}` : ''}`;
    better = row.betterIs === 'lower' ? (va < vb ? 'a' : 'b') : va > vb ? 'a' : 'b';
  } else if (bothBenchmarked && va != null && vb != null) {
    diff = 'identical';
  }
  return { a: headToHeadCellText(cellA, row), b: headToHeadCellText(cellB, row), diff, better };
}
