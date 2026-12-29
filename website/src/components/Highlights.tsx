'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { hasFullStealthCoverage, type Summary } from '@/lib/aggregate';
import { COST_MIN_SESSION_S } from '@/config';
import { fmtDurationMs, fmtPct, fmtUsd } from '@/lib/format';
import { METRICS, selectChart, type MetricAccessor } from '@/lib/select';
import { speedHighlightDetail, speedHighlightParts, speedSegmentWidths } from '@/lib/speed-highlight';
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
  /** Speed card: draw startup, navigation, and teardown as segments of the full round-trip bar. */
  speedParts?: boolean;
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
    format: (v) => fmtDurationMs(v),
    scopeNote: 'baseline targets · concurrency 1',
    speedParts: true,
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

const STARTUP_FILL = 'color-mix(in srgb, var(--accent) 46%, white)';
const NAV_FILL = 'color-mix(in srgb, var(--accent) 72%, white)';
const TEARDOWN_FILL = 'var(--accent)';
const REST_FILL = 'color-mix(in srgb, var(--accent) 42%, var(--surface))';
/** Shared by all three highlight cards so names, bars, and values line up. */
const HIGHLIGHT_ROW = 'grid grid-cols-[8.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 rounded-sm';
const HIGHLIGHT_CARD =
  'group flex h-full flex-col rounded-lg border border-line bg-surface p-5 transition-colors hover:border-line-strong';

function SpeedLegend() {
  return (
    <span className="inline-flex items-center gap-x-2 whitespace-nowrap">
      <span className="inline-flex items-center gap-1">
        <span aria-hidden className="h-2 w-3 rounded-sm" style={{ background: STARTUP_FILL }} />
        Startup
      </span>
      <span className="inline-flex items-center gap-1">
        <span aria-hidden className="h-2 w-3 rounded-sm" style={{ background: NAV_FILL }} />
        Navigation
      </span>
      <span className="inline-flex items-center gap-1">
        <span aria-hidden className="h-2 w-3 rounded-sm" style={{ background: TEARDOWN_FILL }} />
        Teardown
      </span>
    </span>
  );
}

function SpeedBar({
  fullMs,
  startupMs,
  navMs,
  max,
  provisional,
}: {
  fullMs: number;
  startupMs: number | null;
  navMs: number | null;
  max: number;
  provisional: boolean;
}) {
  const tipId = useId();
  const tipRef = useRef<HTMLSpanElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [hot, setHot] = useState<'startup' | 'nav' | 'teardown' | null>(null);
  const [tipShift, setTipShift] = useState(0);
  const parts = speedHighlightParts(fullMs, startupMs, navMs);
  const widths = speedSegmentWidths(parts);
  const detail = speedHighlightDetail(parts, fmtDurationMs);
  const open = hovered || focused || pinned;
  const barPct = Math.max(2, (fullMs / max) * 100);
  const segmented = parts.startupMs != null || parts.navMs != null;

  useLayoutEffect(() => {
    if (!open) {
      setTipShift(0);
      return;
    }
    const tip = tipRef.current;
    if (!tip) return;
    tip.style.transform = 'none';
    const rect = tip.getBoundingClientRect();
    let shift = 0;
    if (rect.right > window.innerWidth - 8) shift = window.innerWidth - 8 - rect.right;
    if (rect.left + shift < 8) shift += 8 - (rect.left + shift);
    setTipShift(shift);
  }, [open, detail]);

  return (
    <span className="relative block h-3 min-w-0">
      <button
        type="button"
        aria-label={detail}
        aria-describedby={open ? tipId : undefined}
        className="relative block h-3 w-full rounded-sm bg-sunken text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => {
          setHovered(false);
          setHot(null);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setPinned(false);
        }}
        onClick={(event) => {
          event.stopPropagation();
          setPinned((value) => !value);
        }}
      >
        <span
          className="flex h-full overflow-hidden rounded-sm"
          style={{ width: `${barPct}%`, opacity: provisional ? 0.4 : 1 }}
        >
          {widths.startupPct > 0 ? (
            <span
              className="h-full shrink-0"
              style={{
                width: `${widths.startupPct}%`,
                background: STARTUP_FILL,
                filter: hot === 'startup' ? 'brightness(1.18)' : undefined,
              }}
              onMouseEnter={() => setHot('startup')}
              onMouseLeave={() => setHot(null)}
            />
          ) : null}
          {widths.navPct > 0 ? (
            <span
              className="h-full shrink-0"
              style={{
                width: `${widths.navPct}%`,
                background: NAV_FILL,
                filter: hot === 'nav' ? 'brightness(1.18)' : undefined,
              }}
              onMouseEnter={() => setHot('nav')}
              onMouseLeave={() => setHot(null)}
            />
          ) : null}
          {widths.teardownPct > 0 ? (
            <span
              className="h-full shrink-0"
              style={{
                width: `${widths.teardownPct}%`,
                background: TEARDOWN_FILL,
                filter: hot === 'teardown' ? 'brightness(1.18)' : undefined,
              }}
              onMouseEnter={() => setHot('teardown')}
              onMouseLeave={() => setHot(null)}
            />
          ) : null}
          {widths.restPct > 0 || !segmented ? (
            <span className="h-full min-w-0 flex-1" style={{ background: segmented ? REST_FILL : 'var(--accent)' }} />
          ) : null}
        </span>
      </button>
      {open ? (
        <span
          ref={tipRef}
          id={tipId}
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-0 z-20 mb-1.5 w-max max-w-[min(22rem,calc(100vw-1rem))] whitespace-normal rounded-md border border-line-strong bg-ground px-2.5 py-1.5 text-left text-xs font-normal leading-snug text-ink shadow-lg"
          style={{ transform: tipShift ? `translateX(${tipShift}px)` : undefined }}
        >
          {detail}
        </span>
      ) : null}
    </span>
  );
}

export function Highlights({ summary }: { summary: Summary }) {
  const hasFullStealth = hasFullStealthCoverage(summary);
  return (
    <section id="highlights" aria-label="Highlights">
      <h2 className="mb-6 font-display text-2xl text-ink">Highlights</h2>
      <div className="grid gap-5 md:grid-cols-3">
        {SPECS.map((spec) => {
          if (spec.targetSet === 'protected' && !hasFullStealth) {
            return (
              <div key={spec.id} className="rounded-lg border border-line bg-surface p-5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-lg text-ink">{spec.title}</h3>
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
          const navSel = spec.speedParts
            ? selectChart(summary, spec.targetSet, '1', null, false, METRICS.navigation)
            : null;
          const startupSel = spec.speedParts
            ? selectChart(summary, spec.targetSet, '1', null, false, METRICS.sessionReady)
            : null;
          const navByProvider = new Map((navSel?.data ?? []).map((d) => [d.provider, d.value] as const));
          const startupByProvider = new Map((startupSel?.data ?? []).map((d) => [d.provider, d.value] as const));
          const ranked = sel.data
            .filter((d) => d.value != null)
            .sort((a, b) => (spec.direction === 'lower' ? a.value! - b.value! : b.value! - a.value!));
          const max = ranked.length ? Math.max(...ranked.map((d) => d.value!)) : 1;
          const noValue = sel.data.length - ranked.length;
          const notBenchmarked = sel.notBenchmarked.length;
          return (
            <div key={spec.id} className={HIGHLIGHT_CARD}>
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-display text-lg text-ink">{spec.title}</h3>
                <a href={spec.anchor} className="text-xs text-ink-3 hover:text-ink-2 hover:underline">
                  Details →
                </a>
              </div>
              <p className="mt-0.5 text-xs text-ink-3">{spec.metricLabel}</p>
              <ol className="mt-3 space-y-1.5">
                {ranked.map((d) => {
                  const navValue = spec.speedParts ? (navByProvider.get(d.provider) ?? null) : null;
                  const startupValue = spec.speedParts ? (startupByProvider.get(d.provider) ?? null) : null;
                  return (
                    <ProviderListRow key={d.provider} slug={d.provider} className={HIGHLIGHT_ROW}>
                      <ProviderLabel
                        slug={d.provider}
                        href={`/providers/${d.provider}/`}
                        className={`truncate text-xs !font-normal ${d.provisional ? '!text-ink-4' : '!text-ink-2'}`}
                      />
                      {spec.speedParts ? (
                        <SpeedBar
                          fullMs={d.value!}
                          startupMs={startupValue}
                          navMs={navValue}
                          max={max}
                          provisional={d.provisional}
                        />
                      ) : (
                        <span className="h-3 rounded-sm bg-sunken">
                          <span
                            className="block h-full rounded-sm bg-accent"
                            style={{
                              width: `${Math.max(2, (d.value! / max) * 100)}%`,
                              opacity: d.provisional ? 0.4 : 1,
                            }}
                          />
                        </span>
                      )}
                      <span
                        className={`num w-full text-right text-xs whitespace-nowrap ${d.provisional ? 'text-ink-4' : 'text-ink'}`}
                      >
                        {spec.format(d.value!)}
                        {d.provisional ? '*' : ''}
                      </span>
                    </ProviderListRow>
                  );
                })}
              </ol>
              {ranked.length === 0 && <p className="mt-3 text-xs text-ink-3">No measured values for this metric.</p>}
              <p className="mt-auto flex h-[3.25rem] flex-wrap items-end gap-x-2 gap-y-1 pt-3 text-[11px] leading-4 text-ink-4">
                {spec.speedParts ? <SpeedLegend /> : null}
                <span>
                  {spec.speedParts ? '· ' : ''}
                  {spec.scopeNote}
                  {ranked.some((d) => d.provisional) ? ' · * single-sample, provisional' : ''}
                  {notBenchmarked > 0 ? ` · ${notBenchmarked} not benchmarked` : ''}
                  {noValue > 0 ? ` · ${noValue} without pricing data` : ''}
                </span>
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
