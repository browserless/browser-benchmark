'use client';

import type { Concurrency, Summary } from '@/lib/aggregate';
import { findCell } from '@/lib/aggregate';
import { antibotName, fmtPct, providerName } from '@/lib/format';
import { useState } from 'react';
import { ScrollableX } from './ScrollableX';
import { ProviderLabel, ProviderTableRow } from './ui';

/**
 * Provider × antibot bypass-rate matrix (§4.7). Cells shade on a single-hue
 * sequential ramp (surface → accent); a dash marks not-benchmarked; every
 * cell carries its target count. Clicking a vendor column sorts the rows by
 * that vendor's bypass rate; clicking it again returns to the overall sort.
 */
/**
 * Discrete 5-step sequential ramp (surface → accent). Binned rather than a
 * continuous gradient so adjacent cells are visually distinguishable; the
 * legend below the table shows the exact bins.
 */
const SHADE_BINS = [
  { min: 0.8, label: '80–100%', mix: 85, darkText: true },
  { min: 0.6, label: '60–79%', mix: 62, darkText: true },
  { min: 0.4, label: '40–59%', mix: 40, darkText: false },
  { min: 0.2, label: '20–39%', mix: 22, darkText: false },
  { min: 0, label: '0–19%', mix: 8, darkText: false },
] as const;

function shadeBin(value: number) {
  return SHADE_BINS.find((b) => value >= b.min) ?? SHADE_BINS[SHADE_BINS.length - 1];
}

export function AntibotMatrix({
  summary,
  concurrency,
  comparableOnly,
}: {
  summary: Summary;
  concurrency: Concurrency;
  comparableOnly: boolean;
}) {
  const [sortBy, setSortBy] = useState<string | null>(null); // null = overall
  const columns: { name: string | null; label: string; targetCount: number }[] = [
    { name: null, label: 'All vendors', targetCount: summary.targetCounts.protected },
    ...[...summary.antibots]
      .sort((a, b) => b.targetCount - a.targetCount)
      .map((ab) => ({ name: ab.name as string | null, label: antibotName(ab.name), targetCount: ab.targetCount })),
  ];

  // Rows sorted best-first by bypass rate in the active sort column at this
  // concurrency; suppressed single-sample providers sink below, not-benchmarked
  // last. Ties on the sort value share a rank (=N); the order between tied
  // rows (broken by the All-vendors value) carries no meaning.
  const sortValue = (p: string): number | null => {
    const cell = findCell(summary.cells, p, 'protected', concurrency, sortBy);
    if (!cell || cell.status !== 'benchmarked') return null;
    if (comparableOnly && cell.sampleProvisional) return null;
    return cell.bypassRate.value;
  };
  const overallValue = (p: string): number =>
    findCell(summary.cells, p, 'protected', concurrency, null)?.bypassRate.value ?? -1;
  const providers = [...summary.providers].sort((a, b) => {
    const va = sortValue(a);
    const vb = sortValue(b);
    if (va == null && vb == null) return a.localeCompare(b);
    if (va == null) return 1;
    if (vb == null) return -1;
    if (va !== vb) return vb - va;
    return overallValue(b) - overallValue(a); // display order only; rank stays tied
  });

  // Competition ranking over rows with a value in the sort column: 1, =2, =2, 4.
  const ranks = new Map<string, { rank: number; tied: boolean }>();
  {
    const ranked = providers
      .map((p) => ({ p, v: sortValue(p) }))
      .filter((e): e is { p: string; v: number } => e.v != null);
    for (const e of ranked) {
      const firstSame = ranked.findIndex((o) => o.v === e.v);
      const tied = ranked.filter((o) => o.v === e.v).length > 1;
      ranks.set(e.p, { rank: firstSame + 1, tied });
    }
  }

  return (
    <div>
      <ScrollableX>
        <table className="w-full min-w-[58rem] table-fixed border-separate border-spacing-0.5 text-sm">
          <colgroup>
            <col className="w-44" />
            {columns.map((col) => (
              <col key={col.label} />
            ))}
          </colgroup>
          <caption className="sr-only">
            Bypass rate per provider and antibot vendor at concurrency {concurrency}. Shaded darker teal means a higher
            bypass rate; a dash means the provider was not benchmarked there.
          </caption>
          <thead>
            <tr>
              <th scope="col" className="p-2 text-left text-xs font-normal text-ink-3">
                Provider ↓ · Antibot →
              </th>
              {columns.map((col) => {
                const active = sortBy === col.name;
                return (
                  <th
                    key={col.label}
                    scope="col"
                    className="p-1 text-center"
                    aria-sort={active ? 'descending' : undefined}
                  >
                    <button
                      onClick={() => setSortBy(col.name)}
                      title={
                        active ? 'Rows are sorted by this column' : `Sort providers by their ${col.label} bypass rate`
                      }
                      className={`w-full rounded px-1 py-1 text-xs font-medium hover:bg-sunken hover:text-ink ${
                        active ? 'bg-sunken text-ink' : 'text-ink-2'
                      }`}
                    >
                      {col.label}
                      {active ? (
                        <span aria-hidden className="ml-1 text-[var(--accent)]">
                          ↓
                        </span>
                      ) : null}
                      <span className="num block font-normal text-ink-3">
                        {col.targetCount} target{col.targetCount === 1 ? '' : 's'}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {providers.map((provider) => (
              <ProviderTableRow key={provider} slug={provider}>
                <th scope="row" className="p-2 text-left text-sm font-normal whitespace-nowrap">
                  <span className="num mr-1.5 inline-block w-4 text-right text-xs text-ink-3">
                    {ranks.has(provider) ? `${ranks.get(provider)!.tied ? '=' : ''}${ranks.get(provider)!.rank}` : '-'}
                  </span>
                  <ProviderLabel slug={provider} href={`/providers/${provider}/`} />
                </th>
                {columns.map((col) => {
                  const cell = findCell(summary.cells, provider, 'protected', concurrency, col.name);
                  const value = cell?.bypassRate.value ?? null;
                  const notBenchmarked = cell?.status === 'not_benchmarked';
                  const provisionalSample = cell?.status === 'benchmarked' && value != null && cell.sampleProvisional;
                  const suppressed = comparableOnly && provisionalSample;
                  const thin = col.targetCount < 5;
                  const show = !notBenchmarked && value != null && !suppressed;
                  const iterations = cell?.bypassRate.n ?? 0;
                  const iterationsPassed = value == null ? 0 : Math.round(value * iterations);
                  const flags = `${thin ? ' · thin coverage' : ''}${provisionalSample ? ' · single-sample' : ''}`;
                  const label = notBenchmarked
                    ? `${providerName(provider)} vs ${col.label}: not benchmarked (configuration issue)`
                    : suppressed
                      ? `${providerName(provider)} vs ${col.label}: single-sample data hidden by “comparable samples only”`
                      : value == null
                        ? `${providerName(provider)} vs ${col.label}: no measurement`
                        : col.name === null
                          ? `${providerName(provider)} vs ${col.label}: ${fmtPct(value)} bypass rate (${iterationsPassed}/${iterations} iterations passed) across ${col.targetCount} targets${flags}`
                          : `${providerName(provider)} vs ${col.label}: ${Math.round(value * col.targetCount)}/${col.targetCount} target${col.targetCount === 1 ? '' : 's'} bypassed · ${fmtPct(value)} = ${iterationsPassed}/${iterations} iterations passed${flags}`;
                  return (
                    <td
                      key={col.label}
                      title={label}
                      aria-label={label}
                      className="num rounded p-2 text-center align-middle text-xs"
                      style={{
                        background: show
                          ? `color-mix(in oklab, var(--accent) ${shadeBin(value ?? 0).mix}%, var(--surface))`
                          : 'var(--surface-sunken)',
                        color:
                          show && shadeBin(value ?? 0).darkText
                            ? 'rgba(0,0,0,0.85)'
                            : provisionalSample || !show
                              ? 'var(--text-disabled)'
                              : 'var(--text-primary)',
                      }}
                    >
                      {notBenchmarked ? (
                        <span title="Not benchmarked: configuration issue">†</span>
                      ) : suppressed ? (
                        '*'
                      ) : value == null ? (
                        '--'
                      ) : col.name === null ? (
                        // All-vendors column: a percentage (a real rate over every target).
                        <>
                          {fmtPct(value)}
                          {provisionalSample ? '*' : ''}
                          <span className="block opacity-75">{col.targetCount} tgts</span>
                        </>
                      ) : (
                        // Per-vendor column: a count of targets bypassed of targets, which is honest
                        // at the small target counts each vendor rests on.
                        <>
                          {Math.round(value * col.targetCount)} / {col.targetCount}
                          {provisionalSample ? '*' : ''}
                          <span className="block opacity-75">{fmtPct(value)}</span>
                        </>
                      )}
                    </td>
                  );
                })}
              </ProviderTableRow>
            ))}
          </tbody>
        </table>
      </ScrollableX>
      <div
        className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3"
        aria-label="Bypass rate shading legend"
      >
        <span className="text-ink-2">Bypass rate:</span>
        {[...SHADE_BINS].reverse().map((b) => (
          <span key={b.label} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="h-3.5 w-5 rounded-sm border border-line"
              style={{ background: `color-mix(in oklab, var(--accent) ${b.mix}%, var(--surface))` }}
            />
            <span className="num">{b.label}</span>
          </span>
        ))}
      </div>
      <div
        className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ink-3"
        aria-label="Cell format legend"
      >
        <span className="text-ink-2">Reading a cell:</span>
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden
            className="num rounded border border-line px-2 py-1 text-center text-xs"
            style={{
              background: 'color-mix(in oklab, var(--accent) 85%, var(--surface))',
              color: 'rgba(0,0,0,0.85)',
            }}
          >
            81%
            <span className="block opacity-75">12 tgts</span>
          </span>
          <span>
            All vendors: bypass rate
            <span className="block">over targets tested</span>
          </span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden
            className="num rounded border border-line px-2 py-1 text-center text-xs"
            style={{
              background: 'color-mix(in oklab, var(--accent) 62%, var(--surface))',
              color: 'rgba(0,0,0,0.85)',
            }}
          >
            1 / 1<span className="block opacity-75">78%</span>
          </span>
          <span>
            Per vendor: targets bypassed / targets tested
            <span className="block">over avg. bypass rate across iterations</span>
          </span>
        </span>
      </div>
      <p className="mt-2 text-xs text-ink-3">
        Sorted by {sortBy ? `${antibotName(sortBy)} bypass` : 'All vendors'}, best first · click a column to re-sort ·
        =N shares a rank · † not benchmarked · * single-sample{' '}
        {comparableOnly ? '(hidden by “comparable samples only”)' : '(provisional)'} · -- no measurement
      </p>
      <details className="mt-2 text-xs text-ink-3">
        <summary className="cursor-pointer text-ink-2 hover:text-ink">
          Why does the percentage look different from the number?
        </summary>
        <p className="mt-1 max-w-prose">
          The number counts targets; the percentage counts iterations. Each target is tried roughly ten times: a target
          counts as bypassed when the provider mostly got through, but every blocked iteration still drags the
          percentage down. So 1 / 1 with 78% means the target was reached, just not on every attempt.
        </p>
      </details>
    </div>
  );
}
