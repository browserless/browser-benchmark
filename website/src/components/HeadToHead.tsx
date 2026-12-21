'use client';

import type { Concurrency, Summary, TargetSet } from '@/lib/aggregate';
import { findCell, type Cell } from '@/lib/aggregate';
import { COST_MIN_SESSION_S } from '@/config';
import { fmtMs, fmtPct, fmtUsd, fmtUsdPerHour, providerLogoAlt, providerName } from '@/lib/format';
import { LabeledSelect, ProviderLabel } from './ui';

/**
 * Head-to-head (§4.12): two providers side by side across all metrics.
 * Deltas are absolute values with direction; never a "winner" verdict.
 */

interface MetricRow {
  label: string;
  unit: string;
  betterIs: 'lower' | 'higher';
  get: (c: Cell) => number | null;
  format: (v: number) => string;
  /** Cost rows: mark the figure `est.` where the cell's cost is estimated. */
  marksEstimate?: boolean;
}

const ROWS: MetricRow[] = [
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

function cellText(cell: Cell | undefined, row: MetricRow): { text: string; qualified: boolean } {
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

export function HeadToHead({
  summary,
  targetSet,
  concurrency,
  a,
  b,
  onChange,
}: {
  summary: Summary;
  targetSet: TargetSet;
  concurrency: Concurrency;
  a: string;
  b: string;
  onChange: (u: { a?: string; b?: string; concurrency?: Concurrency }) => void;
}) {
  if (summary.providers.length < 2) {
    return (
      <p className="text-sm text-ink-3">
        Head-to-head comparison requires at least two providers in the selected region and version.
      </p>
    );
  }
  const cellA = findCell(summary.cells, a, targetSet, concurrency, null);
  const cellB = findCell(summary.cells, b, targetSet, concurrency, null);
  const options = summary.providers.map((p) => ({ value: p, label: providerName(p) }));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <LabeledSelect
          label="Provider A"
          value={a}
          options={options}
          onChange={(v) => onChange({ a: v })}
          icon={
            <img
              src={`/logos/${a}.png`}
              alt={providerLogoAlt(a)}
              width={16}
              height={16}
              className="logo-mono h-4 w-4 rounded-[3px]"
            />
          }
        />
        <span className="text-ink-3">vs</span>
        <LabeledSelect
          label="Provider B"
          value={b}
          options={options}
          onChange={(v) => onChange({ b: v })}
          icon={
            <img
              src={`/logos/${b}.png`}
              alt={providerLogoAlt(b)}
              width={16}
              height={16}
              className="logo-mono h-4 w-4 rounded-[3px]"
            />
          }
        />
        <LabeledSelect
          label="Concurrency"
          value={String(concurrency)}
          onChange={(v) => onChange({ concurrency: v === '5' ? 5 : 1 })}
          options={[
            { value: '1', label: '1 (isolated)' },
            { value: '5', label: '5 (under load)' },
          ]}
        />
        <span className="text-xs text-ink-3">{targetSet} targets</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-3">
              <th scope="col" className="py-2 pr-3 font-normal">
                Metric
              </th>
              <th scope="col" className="py-2 pr-3 font-normal">
                <ProviderLabel slug={a} href={`/providers/${a}/`} className="!font-normal !text-ink-2" />
              </th>
              <th scope="col" className="py-2 pr-3 font-normal">
                <ProviderLabel slug={b} href={`/providers/${b}/`} className="!font-normal !text-ink-2" />
              </th>
              <th scope="col" className="py-2 font-normal">
                Difference
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => {
              const va = cellA ? row.get(cellA) : null;
              const vb = cellB ? row.get(cellB) : null;
              const ta = cellText(cellA, row);
              const tb = cellText(cellB, row);
              const bothBenchmarked = cellA?.status === 'benchmarked' && cellB?.status === 'benchmarked';
              let diff = '--';
              let better: 'a' | 'b' | null = null;
              if (bothBenchmarked && va != null && vb != null && va !== vb) {
                diff = `${row.format(Math.abs(va - vb))}${row.unit ? ` ${row.unit}` : ''}`;
                better = row.betterIs === 'lower' ? (va < vb ? 'a' : 'b') : va > vb ? 'a' : 'b';
              } else if (bothBenchmarked && va != null && vb != null) {
                diff = 'identical';
              }
              const cellClass = (side: 'a' | 'b', qualified: boolean) =>
                `num py-2 pr-3 ${
                  better === side ? 'font-medium text-[var(--accent)]' : qualified ? 'text-ink-4' : 'text-ink'
                }`;
              return (
                <tr key={row.label} className="border-b border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-normal text-ink-2">
                    {row.label} {row.unit && <span className="text-ink-3">({row.unit})</span>}
                  </th>
                  <td className={cellClass('a', ta.qualified)}>
                    {ta.text}
                    {better === 'a' ? <span aria-hidden> ●</span> : null}
                    {better === 'a' ? <span className="sr-only"> (better on this metric)</span> : null}
                  </td>
                  <td className={cellClass('b', tb.qualified)}>
                    {tb.text}
                    {better === 'b' ? <span aria-hidden> ●</span> : null}
                    {better === 'b' ? <span className="sr-only"> (better on this metric)</span> : null}
                  </td>
                  <td className="num py-2 text-ink-2">{diff}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-3">
        The teal ● marks the better value on each metric (direction depends on the metric - higher bypass, lower latency
        and cost). * single-sample data · † not benchmarked · -- not measured.
      </p>
    </div>
  );
}
