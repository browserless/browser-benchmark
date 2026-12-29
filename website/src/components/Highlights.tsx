'use client';

import { hasFullStealthCoverage, type Summary } from '@/lib/aggregate';
import { COST_MIN_SESSION_S } from '@/config';
import { fmtMs, fmtPct, fmtUsd } from '@/lib/format';
import { METRICS, selectChart, type MetricAccessor } from '@/lib/select';
import { PageHeading } from './PageHeading';
import { ProviderLabel, ProviderListRow } from './ui';

/**
 * Highlights (AA-style): three compact headline charts up top; Speed,
 * Reliability, Cost; each linking to its full section. Same integrity rules
 * as everywhere: comparable samples only, provisional and not-benchmarked
 * providers stated, never silently dropped.
 */

interface HighlightSpec {
  id: string;
  anchor: string;
  title: string;
  metricLabel: string;
  direction: 'lower' | 'higher';
  targetSet: 'baseline' | 'protected';
  metric: MetricAccessor;
  format: (v: number) => string;
  scopeNote: string;
}

const SPECS: HighlightSpec[] = [
  {
    id: 'speed',
    anchor: '#speed',
    title: 'Speed per browser',
    metricLabel: 'Median full round trip · Lower is better',
    direction: 'lower',
    targetSet: 'baseline',
    metric: METRICS.fullRoundTrip,
    format: (v) => `${fmtMs(v)} ms`,
    scopeNote: 'baseline targets · concurrency 1',
  },
  {
    id: 'reliability',
    anchor: '#reliability',
    title: 'Reliability',
    metricLabel: 'Mean bypass rate · Higher is better',
    direction: 'higher',
    targetSet: 'protected',
    metric: METRICS.bypassRate,
    format: (v) => fmtPct(v),
    scopeNote: 'protected targets · concurrency 1',
  },
  {
    id: 'cost',
    anchor: '#cost-standard',
    title: 'Cost per 1,000 browsers',
    metricLabel: 'Projected cost per 1,000 sessions · Lower is better',
    direction: 'lower',
    targetSet: 'baseline',
    metric: METRICS.costAsMeasured,
    format: (v) => fmtUsd(v, 2),
    scopeNote: `baseline targets · no stealth · each session priced for ${COST_MIN_SESSION_S}+ s`,
  },
];

export function Highlights({ summary }: { summary: Summary }) {
  const hasFullStealth = hasFullStealthCoverage(summary);
  return (
    <section aria-label="Highlights">
      <PageHeading label="Highlights" className="mb-6 font-display text-2xl text-ink" />
      <div className="grid gap-5 md:grid-cols-3">
        {SPECS.map((spec) => {
          if (spec.targetSet === 'protected' && !hasFullStealth) {
            return (
              <div key={spec.id} className="rounded-lg border border-line bg-surface p-5">
                <div className="flex items-baseline justify-between gap-2">
                  <PageHeading
                    as="h3"
                    id={`highlight-${spec.id}`}
                    label={spec.title}
                    className="font-display text-lg text-ink"
                  />
                  <a href={spec.anchor} className="text-xs text-ink-3 hover:text-ink-2 hover:underline">
                    Details →
                  </a>
                </div>
                <p className="mt-0.5 text-xs text-ink-3">{spec.metricLabel}</p>
                <p className="mt-3 text-xs leading-relaxed text-ink-3">
                  Full-stealth measurements are not included in this regional run. Select a full-coverage run to view
                  this metric.
                </p>
                <p className="mt-3 text-[11px] text-ink-4">{spec.scopeNote} · unavailable</p>
              </div>
            );
          }
          // comparableOnly off so every provider with a value appears; provisional
          // (single-sample) figures are shown muted and marked, never dropped.
          const sel = selectChart(summary, spec.targetSet, '1', null, false, spec.metric);
          const ranked = sel.data
            .filter((d) => d.value != null)
            .sort((a, b) => (spec.direction === 'lower' ? a.value! - b.value! : b.value! - a.value!));
          const max = ranked.length ? Math.max(...ranked.map((d) => d.value!)) : 1;
          const noValue = sel.data.length - ranked.length;
          const notBenchmarked = sel.notBenchmarked.length;
          return (
            <div
              key={spec.id}
              className="group rounded-lg border border-line bg-surface p-5 transition-colors hover:border-line-strong"
            >
              <div className="flex items-baseline justify-between gap-2">
                <PageHeading
                  as="h3"
                  id={`highlight-${spec.id}`}
                  label={spec.title}
                  className="font-display text-lg text-ink"
                />
                <a href={spec.anchor} className="text-xs text-ink-3 hover:text-ink-2 hover:underline">
                  Details →
                </a>
              </div>
              <p className="mt-0.5 text-xs text-ink-3">{spec.metricLabel}</p>
              <ol className="mt-3 space-y-1.5">
                {ranked.map((d) => (
                  <ProviderListRow
                    key={d.provider}
                    slug={d.provider}
                    className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-2 rounded-sm"
                  >
                    <ProviderLabel
                      slug={d.provider}
                      href={`/providers/${d.provider}/`}
                      className={`truncate text-xs !font-normal ${d.provisional ? '!text-ink-4' : '!text-ink-2'}`}
                    />
                    <span className="h-3 rounded-sm bg-sunken">
                      <span
                        className="block h-full rounded-sm bg-accent"
                        style={{ width: `${Math.max(2, (d.value! / max) * 100)}%`, opacity: d.provisional ? 0.4 : 1 }}
                      />
                    </span>
                    <span className={`num text-xs ${d.provisional ? 'text-ink-4' : 'text-ink'}`}>
                      {spec.format(d.value!)}
                      {d.provisional ? '*' : ''}
                    </span>
                  </ProviderListRow>
                ))}
              </ol>
              {ranked.length === 0 && <p className="mt-3 text-xs text-ink-3">No measured values for this metric.</p>}
              <p className="mt-3 text-[11px] text-ink-4">
                {spec.scopeNote}
                {ranked.some((d) => d.provisional) ? ' · * single-sample, provisional' : ''}
                {notBenchmarked > 0 ? ` · ${notBenchmarked} not benchmarked` : ''}
                {noValue > 0 ? ` · ${noValue} without pricing data` : ''}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
