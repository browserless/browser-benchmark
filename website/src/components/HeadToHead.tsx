'use client';

import type { Concurrency, Summary, TargetSet } from '@/lib/aggregate';
import { findCell } from '@/lib/aggregate';
import { compareHref, pairTitle } from '@/lib/compare';
import { providerLogoAlt, providerName } from '@/lib/format';
import { compareHeadToHead, HEAD_TO_HEAD_ROWS } from '@/lib/head-to-head';
import { LabeledSelect, ProviderLabel } from './ui';

/**
 * Head-to-head (§4.12): two providers side by side across all metrics.
 * Deltas are absolute values with direction; never a "winner" verdict.
 */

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
            {HEAD_TO_HEAD_ROWS.map((row) => {
              const { a: ta, b: tb, diff, better } = compareHeadToHead(cellA, cellB, row);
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
      {a !== b ? (
        <p className="mt-3 text-sm">
          <a href={compareHref(a, b)} className="text-[var(--accent)] hover:underline">
            See the full {pairTitle(a, b)} comparison, with features and pricing →
          </a>
        </p>
      ) : null}
    </div>
  );
}
