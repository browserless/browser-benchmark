'use client';

import { COST_MIN_SESSION_S, MIN_SAMPLES } from '@/config';
import type { Cell, Summary, TargetSet } from '@/lib/aggregate';
import { findCell } from '@/lib/aggregate';
import { antibotName, fmtMs, fmtPct, fmtUsd, fmtUsdPerHour } from '@/lib/format';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { LabeledSelect, ProviderLabel, ProviderTableRow, Toggle } from './ui';

/**
 * Full results table (§4.13); the reference view. A standalone table
 * with its own filter row, independent of the global filter bar (and it says
 * so). Symbol vocabulary: -- not measured · * provisional · † not
 * benchmarked · est. estimated cost · ‡ cost caveat in the pricing notes. Non-values never render as 0 and always sort last.
 */

interface TableFilters {
  ts: 'all' | TargetSet;
  conc: 'all' | '1' | '5';
  ab: string; // "all" or vendor
  samples: 'all' | 'min5';
  status: 'all' | 'benchmarked' | 'not_benchmarked';
}

interface TableRow {
  provider: string;
  targetSet: TargetSet;
  cell: Cell;
  cell5: Cell | undefined;
  frtDelta: number | null;
}

type Group = 0 | 1 | 2 | 3; // measured, provisional, not measured, not benchmarked

interface ColumnDef {
  id: string;
  group: string;
  label: string;
  unit?: string;
  betterFirst?: 'asc' | 'desc';
  secondary?: boolean;
  numeric: boolean;
  value: (r: TableRow) => number | string | null;
  render: (r: TableRow) => { text: string; group: Group };
}

function csvField(s: string): string {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function numCell(cell: Cell, v: number | null, format: (v: number) => string): { text: string; group: Group } {
  if (cell.status === 'not_benchmarked') return { text: '†', group: 3 };
  if (v == null) return { text: '--', group: 2 };
  if (cell.sampleProvisional) return { text: `${format(v)}*`, group: 1 };
  return { text: format(v), group: 0 };
}

function makeColumns(expanded: boolean, summary: Summary): ColumnDef[] {
  const cols: ColumnDef[] = [
    {
      id: 'set',
      group: 'Provider',
      label: 'Set',
      numeric: false,
      value: (r) => r.targetSet,
      render: (r) => ({ text: r.targetSet, group: 0 }),
    },
    {
      id: 'targets',
      group: 'Coverage',
      label: 'Targets',
      betterFirst: 'desc',
      numeric: true,
      value: (r) => (r.cell.status === 'benchmarked' ? r.cell.bypassRate.targetCount : null),
      render: (r) =>
        r.cell.status === 'not_benchmarked'
          ? { text: '†', group: 3 }
          : { text: String(r.cell.bypassRate.targetCount), group: 0 },
    },
    {
      id: 'samples',
      group: 'Coverage',
      label: 'Samples',
      unit: 'per target',
      betterFirst: 'desc',
      numeric: true,
      value: (r) => (r.cell.status === 'benchmarked' ? r.cell.maxSampleSize : null),
      render: (r) =>
        r.cell.status === 'not_benchmarked'
          ? { text: '†', group: 3 }
          : { text: `n=${r.cell.maxSampleSize}`, group: r.cell.sampleProvisional ? 1 : 0 },
    },
  ];
  if (expanded) {
    cols.push({
      id: 'browser',
      group: 'Coverage',
      label: 'Browser',
      numeric: false,
      secondary: true,
      value: (r) => r.cell.browserVersion,
      render: (r) => ({
        text: r.cell.browserVersion ?? '--',
        group: r.cell.browserVersion ? 0 : 2,
      }),
    });
  }
  cols.push(
    {
      id: 'bypass',
      group: 'Reliability',
      label: 'Bypass',
      unit: '%',
      betterFirst: 'desc',
      numeric: true,
      value: (r) => r.cell.bypassRate.value,
      render: (r) => numCell(r.cell, r.cell.bypassRate.value, (v) => fmtPct(v, 1)),
    },
    {
      id: 'failure',
      group: 'Reliability',
      label: 'Failure',
      unit: '%',
      betterFirst: 'asc',
      numeric: true,
      value: (r) => r.cell.failureRate.value,
      render: (r) => numCell(r.cell, r.cell.failureRate.value, (v) => fmtPct(v, 1)),
    },
    {
      id: 'completion',
      group: 'Reliability',
      label: 'Completion',
      unit: '%',
      betterFirst: 'desc',
      numeric: true,
      value: (r) => r.cell.completionRate.value,
      render: (r) => numCell(r.cell, r.cell.completionRate.value, (v) => fmtPct(v, 1)),
    },
    {
      id: 'sr',
      group: 'Speed',
      label: 'Session ready',
      unit: 'median / ms',
      betterFirst: 'asc',
      numeric: true,
      value: (r) => r.cell.sessionReadyMs.value,
      render: (r) => numCell(r.cell, r.cell.sessionReadyMs.value, fmtMs),
    },
  );
  if (expanded) {
    cols.push({
      id: 'srRange',
      group: 'Speed',
      label: 'SR min–max',
      unit: 'ms',
      numeric: false,
      secondary: true,
      value: (r) => r.cell.sessionReadyMs.bandLoMs,
      render: (r) => {
        const { bandLoMs, bandHiMs } = r.cell.sessionReadyMs;
        if (r.cell.status === 'not_benchmarked') return { text: '†', group: 3 };
        if (bandLoMs == null || bandHiMs == null) return { text: '--', group: 2 };
        return { text: `${fmtMs(bandLoMs)}–${fmtMs(bandHiMs)}`, group: 0 };
      },
    });
  }
  cols.push(
    {
      id: 'nav',
      group: 'Speed',
      label: 'Navigation',
      unit: 'median / ms',
      betterFirst: 'asc',
      numeric: true,
      value: (r) => r.cell.navigationMs.value,
      render: (r) => numCell(r.cell, r.cell.navigationMs.value, fmtMs),
    },
    {
      id: 'frt',
      group: 'Speed',
      label: 'Round trip',
      unit: 'median / ms',
      betterFirst: 'asc',
      numeric: true,
      value: (r) => r.cell.fullRoundTripMs.value,
      render: (r) => numCell(r.cell, r.cell.fullRoundTripMs.value, fmtMs),
    },
    {
      id: 'consistency',
      group: 'Speed',
      label: 'Consistency',
      unit: 'σ / ms',
      betterFirst: 'asc',
      numeric: true,
      value: (r) => r.cell.consistencyMs.value,
      render: (r) => numCell(r.cell, r.cell.consistencyMs.value, fmtMs),
    },
    {
      id: 'cost10',
      group: 'Cost',
      label: 'Per hour',
      unit: 'USD / standard browser-hour',
      betterFirst: 'asc',
      numeric: true,
      value: (r) => r.cell.costAt10MinUsd,
      render: (r) => numCell(r.cell, r.cell.costAt10MinUsd, (v) => fmtUsdPerHour(v)),
    },
    {
      id: 'cost1k',
      group: 'Cost',
      label: 'Projected',
      unit: `USD / 1k sessions (proj., ${COST_MIN_SESSION_S}+ s each)`,
      betterFirst: 'asc',
      numeric: true,
      value: (r) => r.cell.costPer1000Usd.value,
      render: (r) => {
        const caveat = summary.pricing?.projectionNotes?.[r.provider]?.[r.targetSet] ? ' ‡' : '';
        return numCell(
          r.cell,
          r.cell.costPer1000Usd.value,
          (v) => `${fmtUsd(v, 2)}${r.cell.costEstimated ? ' est.' : ''}${caveat}`,
        );
      },
    },
    {
      id: 'delta5',
      group: 'Scaling',
      label: 'Δ round trip at c5',
      unit: '%',
      betterFirst: 'asc',
      numeric: true,
      value: (r) => r.frtDelta,
      render: (r) => {
        if (r.cell.status === 'not_benchmarked') return { text: '†', group: 3 };
        if (r.frtDelta == null) return { text: '--', group: 2 };
        const provisional = r.cell.sampleProvisional || Boolean(r.cell5?.sampleProvisional);
        return {
          text: `${r.frtDelta > 0 ? '+' : ''}${r.frtDelta.toFixed(0)}%${provisional ? '*' : ''}`,
          group: provisional ? 1 : 0,
        };
      },
    },
  );
  return cols;
}

export function ResultsTable({
  summary,
  params,
  setParams,
  rowsReady = true,
  rowsFailed = false,
  onNeedRows,
}: {
  summary: Summary;
  /** False until the per-target rows have been fetched. */
  rowsReady?: boolean;
  rowsFailed?: boolean;
  /** Called when a row is expanded before the per-target rows have loaded. */
  onNeedRows?: () => void;
  params: Record<string, string>;
  setParams: (u: Record<string, string | null>) => void;
}) {
  const filters: TableFilters = {
    ts: params.t_ts === 'baseline' || params.t_ts === 'protected' ? params.t_ts : 'all',
    conc: params.t_conc === '1' || params.t_conc === '5' ? params.t_conc : 'all',
    ab: summary.antibots.some((a) => a.name === params.t_ab) ? params.t_ab : 'all',
    samples: params.t_n === 'min5' ? 'min5' : 'all',
    status: params.t_status === 'benchmarked' || params.t_status === 'not_benchmarked' ? params.t_status : 'all',
  };
  const expanded = params.cols === 'x';
  const sortCol = params.sort ?? 'frt';
  const sortDir: 'asc' | 'desc' | null = params.dir === 'asc' || params.dir === 'desc' ? params.dir : null;
  const [openRow, setOpenRow] = useState<string | null>(null);
  useEffect(() => {
    if (openRow != null && !rowsReady) onNeedRows?.();
  }, [openRow, rowsReady, onNeedRows]);

  const columns = useMemo(() => makeColumns(expanded, summary), [expanded, summary]);

  const antibot = filters.ab === 'all' ? null : filters.ab;
  const primaryConc = filters.conc === '5' ? 5 : 1;

  const rows: TableRow[] = useMemo(() => {
    const targetSets: TargetSet[] =
      filters.ts === 'all'
        ? antibot
          ? ['protected'] // baseline rows carry no antibot field
          : ['baseline', 'protected']
        : [filters.ts];
    const out: TableRow[] = [];
    for (const provider of summary.providers) {
      for (const ts of targetSets) {
        const cell = findCell(summary.cells, provider, ts, primaryConc, ts === 'protected' ? antibot : null);
        if (!cell || cell.status === 'no_data') continue;
        if (filters.samples === 'min5' && cell.status === 'benchmarked' && cell.maxSampleSize < MIN_SAMPLES) continue;
        if (filters.status === 'benchmarked' && cell.status !== 'benchmarked') continue;
        if (filters.status === 'not_benchmarked' && cell.status !== 'not_benchmarked') continue;
        const cell5 = findCell(summary.cells, provider, ts, 5, ts === 'protected' ? antibot : null);
        const frt1 =
          findCell(summary.cells, provider, ts, 1, ts === 'protected' ? antibot : null)?.fullRoundTripMs.value ?? null;
        const frt5 = cell5?.fullRoundTripMs.value ?? null;
        out.push({
          provider,
          targetSet: ts,
          cell,
          cell5,
          frtDelta: frt1 != null && frt5 != null && frt1 > 0 ? ((frt5 - frt1) / frt1) * 100 : null,
        });
      }
    }
    return out;
  }, [summary, filters.ts, filters.samples, filters.status, antibot, primaryConc]);

  const activeCol = columns.find((c) => c.id === sortCol) ?? columns.find((c) => c.id === 'frt')!;
  const dir = sortDir ?? activeCol.betterFirst ?? 'asc';

  const sorted = useMemo(() => {
    const rendered = rows.map((r) => ({ r, cell: activeCol.render(r), v: activeCol.value(r) }));
    return rendered
      .sort((a, b) => {
        // Non-values sort last regardless of direction (rule from §4.13):
        // measured < provisional < not-measured < not-benchmarked.
        if (a.cell.group !== b.cell.group) return a.cell.group - b.cell.group;
        const va = a.v;
        const vb = b.v;
        if (va == null && vb == null) return a.r.provider.localeCompare(b.r.provider);
        if (va == null) return 1;
        if (vb == null) return -1;
        const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
        return dir === 'asc' ? cmp : -cmp;
      })
      .map((x) => x.r);
  }, [rows, activeCol, dir]);

  const groups = ['Provider', 'Coverage', 'Reliability', 'Speed', 'Cost', 'Scaling'];
  const groupSpans = groups.map((g) => ({
    g,
    span: (g === 'Provider' ? 1 : 0) + columns.filter((c) => c.group === g).length,
  }));

  function onSort(col: ColumnDef) {
    if (!col.numeric && !col.betterFirst) return;
    if (sortCol === col.id) {
      setParams({ dir: dir === 'asc' ? 'desc' : 'asc', sort: col.id });
    } else {
      setParams({ sort: col.id, dir: col.betterFirst ?? 'asc' });
    }
  }

  function exportCsv() {
    const header = [
      'provider',
      'target_set',
      'concurrency',
      'status',
      'qualifier',
      ...columns.filter((c) => c.id !== 'set').map((c) => c.id),
      'cost_note',
    ];
    const lines = [header.join(',')];
    for (const r of sorted) {
      const qualifier =
        r.cell.status === 'not_benchmarked'
          ? '†'
          : [r.cell.sampleProvisional ? '*' : '', r.cell.costEstimated ? 'est.' : ''].filter(Boolean).join(' ');
      const values = columns
        .filter((c) => c.id !== 'set')
        .map((c) => {
          const v = c.value(r);
          return csvField(v == null ? '' : String(typeof v === 'number' ? +v.toFixed(4) : v));
        });
      const note = summary.pricing?.projectionNotes?.[r.provider]?.[r.targetSet] ?? '';
      lines.push(
        [r.provider, r.targetSet, String(primaryConc), r.cell.status, qualifier, ...values, csvField(note)].join(','),
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'benchmark-table.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const detailRows = (r: TableRow) =>
    summary.rows.filter(
      (row) =>
        row.provider === r.provider &&
        row.targetSet === r.targetSet &&
        row.concurrency === primaryConc &&
        (antibot == null || row.antibot === antibot),
    );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <LabeledSelect
          label="Target set"
          value={filters.ts}
          onChange={(v) => setParams({ t_ts: v === 'all' ? null : v })}
          options={[
            { value: 'all', label: 'All' },
            { value: 'baseline', label: 'Baseline' },
            { value: 'protected', label: 'Protected' },
          ]}
        />
        <LabeledSelect
          label="Concurrency"
          value={filters.conc}
          onChange={(v) => setParams({ t_conc: v === 'all' ? null : v })}
          options={[
            { value: 'all', label: 'All (shown at 1)' },
            { value: '1', label: '1 (isolated)' },
            { value: '5', label: '5 (under load)' },
          ]}
        />
        <LabeledSelect
          label="Antibot"
          value={filters.ab}
          onChange={(v) => setParams({ t_ab: v === 'all' ? null : v })}
          options={[
            { value: 'all', label: 'All' },
            ...summary.antibots.map((a) => ({
              value: a.name,
              label: `${antibotName(a.name)} (${a.targetCount})`,
            })),
          ]}
        />
        <LabeledSelect
          label="Samples"
          value={filters.samples}
          onChange={(v) => setParams({ t_n: v === 'all' ? null : v })}
          options={[
            { value: 'all', label: 'All' },
            { value: 'min5', label: `n ≥ ${MIN_SAMPLES} only` },
          ]}
        />
        <LabeledSelect
          label="Status"
          value={filters.status}
          onChange={(v) => setParams({ t_status: v === 'all' ? null : v })}
          options={[
            { value: 'all', label: 'All' },
            { value: 'benchmarked', label: 'Benchmarked only' },
            { value: 'not_benchmarked', label: 'Not benchmarked' },
          ]}
        />
        <Toggle label="Expand columns" checked={expanded} onChange={(v) => setParams({ cols: v ? 'x' : null })} />
        <button
          onClick={exportCsv}
          className="rounded-md border border-line bg-sunken px-2.5 py-1.5 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
        >
          Export CSV (current view)
        </button>
        <a
          href={`api/runs/${summary.fileName}`}
          className="rounded-md border border-line bg-sunken px-2.5 py-1.5 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
        >
          Raw JSONL
        </a>
      </div>
      <p className="mb-2 text-xs text-ink-3">
        These filters are independent of the global filter bar above; the table is standalone.{' '}
        {filters.conc === 'all'
          ? 'Latency, reliability, and cost columns are shown at concurrency 1 (isolated). The Scaling column shows the round-trip change at concurrency 5.'
          : `Columns shown at concurrency ${filters.conc}${filters.conc === '5' ? ' (under load; includes queueing and contention)' : ' (isolated)'}. The Scaling column always compares 1 → 5.`}
        {antibot && filters.ts === 'all'
          ? ' Baseline rows are hidden while an antibot vendor is selected; baseline targets carry no antibot.'
          : ''}
      </p>

      <div className="max-h-[42rem] overflow-auto rounded-lg border border-line">
        <table className="w-full min-w-[74rem] border-collapse text-sm">
          <thead className="sticky top-0 z-20">
            <tr className="bg-sunken text-xs text-ink-3">
              <th className="sticky left-0 z-10 border-b border-line bg-sunken p-2 text-left" scope="col" />
              {groupSpans.map(({ g, span }) =>
                span > 0 ? (
                  <th
                    key={g}
                    colSpan={span}
                    scope="colgroup"
                    className="border-b border-l border-line p-2 text-left font-medium tracking-wide uppercase"
                  >
                    {g}
                  </th>
                ) : null,
              )}
              <th className="border-b border-l border-line p-2" scope="col" />
            </tr>
            <tr className="bg-sunken text-xs text-ink-3">
              <th scope="col" className="sticky left-0 z-10 border-b border-line bg-sunken p-2 text-left font-normal">
                Provider · Status
              </th>
              {columns.map((c) => {
                const sortable = c.numeric || c.betterFirst;
                const active = activeCol.id === c.id;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    className="border-b border-line p-2 text-left font-normal whitespace-nowrap"
                  >
                    {sortable ? (
                      <button
                        onClick={() => onSort(c)}
                        aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                        className={`inline-flex items-center gap-1 hover:text-ink ${active ? 'text-ink' : ''}`}
                      >
                        {c.label}
                        <span aria-hidden className={active ? 'text-[var(--accent)]' : 'opacity-30'}>
                          {active ? (dir === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </button>
                    ) : (
                      c.label
                    )}
                    {c.unit && <span className="block text-[10px] text-ink-4">{c.unit}</span>}
                  </th>
                );
              })}
              <th scope="col" className="border-b border-line p-2 text-left font-normal">
                Detail
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const key = `${r.provider}-${r.targetSet}`;
              const open = openRow === key;
              return (
                <Fragment key={key}>
                  <ProviderTableRow slug={r.provider} className="border-b border-line bg-surface">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-b border-line bg-surface p-2 text-left font-normal whitespace-nowrap"
                    >
                      <button
                        onClick={() => setOpenRow(open ? null : key)}
                        aria-expanded={open}
                        className="inline-flex items-center gap-1.5 text-left"
                      >
                        <span aria-hidden className="text-ink-3">
                          {open ? '▾' : '▸'}
                        </span>
                        <ProviderLabel slug={r.provider} />
                      </button>
                      {r.cell.status === 'not_benchmarked' ? (
                        <span className="ml-1.5 text-xs text-ink-4" title={r.cell.harnessError ?? undefined}>
                          † not benchmarked
                        </span>
                      ) : null}
                    </th>
                    {columns.map((c) => {
                      const rendered = c.render(r);
                      const cls =
                        rendered.group === 0 ? 'text-ink' : rendered.group === 1 ? 'text-ink-4' : 'text-ink-4';
                      return (
                        <td
                          key={c.id}
                          className={`num border-b border-line p-2 whitespace-nowrap ${cls}`}
                          title={
                            rendered.group === 1
                              ? 'Provisional; single sample or below the sample threshold'
                              : rendered.group === 3
                                ? (r.cell.harnessError ?? 'Not benchmarked: configuration issue')
                                : undefined
                          }
                        >
                          {rendered.text}
                        </td>
                      );
                    })}
                    <td className="border-b border-line p-2 whitespace-nowrap">
                      <a href={`providers/${r.provider}/`} className="text-xs text-[var(--accent)] hover:underline">
                        Provider →
                      </a>
                    </td>
                  </ProviderTableRow>
                  {open && (
                    <tr>
                      <td colSpan={columns.length + 2} className="border-b border-line bg-sunken p-3">
                        {rowsReady ? (
                          <RowDetail rows={detailRows(r)} />
                        ) : (
                          <p className="text-xs text-ink-3" aria-busy={!rowsFailed}>
                            {rowsFailed
                              ? "Couldn't load per-target rows. Reload the page to try again."
                              : 'Loading per-target rows…'}
                          </p>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-2 rounded-md border border-line bg-sunken px-3 py-2 text-xs text-ink-3">
        <span className="font-medium text-ink-2">Key: </span>
        <span className="num">--</span> not measured or not applicable; the metric wasn’t collected for this provider,
        or doesn’t apply to it (for example, a provider with no browser-time charge has no hourly price) ·{' '}
        <span className="num">*</span> provisional; single sample or below n=
        {MIN_SAMPLES}; value shown but qualified · <span className="num">†</span> not benchmarked - the provider failed
        to run for configuration, billing, or auth reasons (hover for the raw error) · <span className="num">est.</span>{' '}
        estimated cost; the provider didn’t record proxy bandwidth, so the other providers’ median on the same targets
        is used · <span className="num">‡</span> projected cost has a caveat in the provider’s pricing notes (for
        example, Kernel bills setup and teardown time outside the timed session) · a plain number is measured with
        adequate samples. Non-values never sort as zero and always sort last.
      </div>
    </div>
  );
}

function RowDetail({ rows }: { rows: Summary['rows'] }) {
  if (rows.length === 0) return <p className="text-xs text-ink-3">No per-target rows under the current filters.</p>;
  return (
    <div className="max-h-80 overflow-auto">
      <table className="w-full min-w-[56rem] text-xs">
        <thead>
          <tr className="text-left text-ink-3">
            <th scope="col" className="p-1.5 font-normal">
              Target
            </th>
            <th scope="col" className="p-1.5 font-normal">
              Antibot
            </th>
            <th scope="col" className="p-1.5 font-normal">
              n
            </th>
            <th scope="col" className="p-1.5 font-normal">
              Round trip median (ms)
            </th>
            <th scope="col" className="p-1.5 font-normal">
              Bypass
            </th>
            <th scope="col" className="p-1.5 font-normal">
              Status
            </th>
            <th scope="col" className="p-1.5 font-normal">
              Browser
            </th>
            <th scope="col" className="p-1.5 font-normal">
              Iterations / error
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.target} className="border-t border-line align-top">
              <td className="p-1.5">
                <a href={row.url} rel="noopener noreferrer" target="_blank" className="text-ink-2 hover:underline">
                  {row.target}
                </a>
              </td>
              <td className="p-1.5 text-ink-3">{row.antibot ? antibotName(row.antibot) : '--'}</td>
              <td className="num p-1.5">{row.sampleSize}</td>
              <td className="num p-1.5">
                {row.allFailed
                  ? '--'
                  : fmtMs(
                      row.fullRoundTrip?.medianMs ?? row.iterations.find((i) => !i.failed)?.fullRoundTripMs ?? null,
                    )}
                {row.sampleSize < MIN_SAMPLES && !row.allFailed ? '*' : ''}
              </td>
              <td className="num p-1.5">{fmtPct(row.bypassRate)}</td>
              <td className="p-1.5 text-ink-3">
                {row.status === 'harness_error'
                  ? '† not benchmarked'
                  : row.status === 'blocked'
                    ? 'blocked (antibot)'
                    : row.status === 'infra_failure'
                      ? 'infra failure'
                      : 'ok'}
              </td>
              <td className="p-1.5 text-ink-3">{row.browserVersion ?? '--'}</td>
              <td className="p-1.5 text-ink-3">
                <details>
                  <summary className="cursor-pointer">
                    {row.iterations.length} iteration{row.iterations.length === 1 ? '' : 's'}
                    {row.errorMessages.length > 0 ? ' · errors' : ''}
                  </summary>
                  <ul className="mt-1 space-y-0.5">
                    {row.iterations.map((it, i) => (
                      <li key={i} className="num">
                        #{i + 1}: ready {fmtMs(it.sessionReadyMs)} · nav {fmtMs(it.navigationMs)} · rt{' '}
                        {fmtMs(it.fullRoundTripMs)}
                        {it.blocked ? ' · blocked' : it.failed ? ' · failed' : ''}
                        {it.errorMessage ? `; ${it.errorMessage}` : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
