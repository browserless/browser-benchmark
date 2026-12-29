'use client';

import { providerName } from '@/lib/format';
import { SpeedPartsBar, SpeedPartsLegend } from './SpeedPartsBar';
import { HoverNote, ProviderLabel, ProviderListRow } from './ui';

/**
 * Ranked horizontal bar chart. One colour for all bars (§5.3); no vendor is
 * visually privileged. Uncertainty is first-class: error bands render where a
 * distribution exists, and provisional (single-sample) figures are muted via
 * opacity with an explanatory tooltip (rule 3.2).
 */

export interface BarDatum {
  provider: string;
  value: number | null;
  bandLo?: number | null;
  bandHi?: number | null;
  /** Second series (concurrency 5) in compare mode. */
  value2?: number | null;
  bandLo2?: number | null;
  bandHi2?: number | null;
  n: number;
  n2?: number;
  targetCount: number;
  provisional: boolean;
  thinTargets: boolean;
  /** Marked * with a footnote under the chart (e.g. an estimated cost), without muting the bar. */
  marked?: boolean;
  /** The footnote, also shown on hover over the marked value. */
  markNote?: string;
  /** Full round trip only: median session-ready time for the same filters. */
  startupMs?: number | null;
  /** Full round trip only: median navigation time for the same filters. */
  navMs?: number | null;
  startupMs2?: number | null;
  navMs2?: number | null;
}

export interface RankBarChartProps {
  data: BarDatum[];
  /** Providers excluded by the comparable-samples toggle. */
  excluded: { provider: string; reason: string }[];
  /** Providers that failed to run; rendered in a separate group, never interleaved. */
  notBenchmarked: { provider: string; reason: string }[];
  format: (v: number) => string;
  unit: string;
  direction: 'lower' | 'higher';
  compare?: boolean;
  seriesLabels?: [string, string];
  /** Lines shown under the chart explaining * on marked bars. */
  footnotes?: string[];
  /** Fixed domain max (e.g. 1 for rates); otherwise scaled to data. */
  domainMax?: number;
  ariaLabel: string;
  /** Draw startup, navigation, and teardown segments on each full round-trip bar. */
  speedParts?: boolean;
}

function meta(d: BarDatum, n: number): string {
  const parts = [`n=${n}`];
  parts.push(`${d.targetCount} target${d.targetCount === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

function Bar({
  value,
  bandLo,
  bandHi,
  max,
  color,
  provisional,
}: {
  value: number;
  bandLo?: number | null;
  bandHi?: number | null;
  max: number;
  color: string;
  provisional: boolean;
}) {
  const pct = Math.max(0.5, (value / max) * 100);
  return (
    <div className="relative h-5 w-full rounded-sm bg-sunken">
      <div
        className="h-full rounded-sm"
        style={{ width: `${pct}%`, background: color, opacity: provisional ? 0.35 : 1 }}
      />
      {bandLo != null && bandHi != null && bandHi > bandLo ? (
        <div
          aria-hidden
          className="absolute top-1/2 h-px -translate-y-1/2 bg-white/60"
          style={{
            left: `${Math.min(100, (bandLo / max) * 100)}%`,
            width: `${Math.min(100, ((bandHi - bandLo) / max) * 100)}%`,
          }}
        >
          <span className="absolute left-0 top-1/2 h-1.5 w-px -translate-y-1/2 bg-white/60" />
          <span className="absolute right-0 top-1/2 h-1.5 w-px -translate-y-1/2 bg-white/60" />
        </div>
      ) : null}
    </div>
  );
}

export function RankBarChart({
  data,
  excluded,
  notBenchmarked,
  format,
  unit,
  direction,
  compare = false,
  seriesLabels = ['Concurrency 1 (isolated)', 'Concurrency 5 (under load)'],
  domainMax,
  ariaLabel,
  footnotes = [],
  speedParts = false,
}: RankBarChartProps) {
  const withValues = data.filter((d) => d.value != null);
  const noValue = data.filter((d) => d.value == null);
  const sorted = [...withValues].sort((a, b) => (direction === 'lower' ? a.value! - b.value! : b.value! - a.value!));
  const allValues = sorted.flatMap((d) =>
    [d.value, d.value2, d.bandHi, d.bandHi2].filter((v): v is number => v != null),
  );
  const max = domainMax ?? (allValues.length ? Math.max(...allValues) * 1.05 : 1);

  return (
    <figure aria-label={ariaLabel}>
      {speedParts ? (
        <div className="mb-6 text-xs text-ink-3" data-speed-legend="">
          <SpeedPartsLegend />
        </div>
      ) : null}
      {compare && (
        <div className={`${speedParts ? 'mb-6' : 'mb-2'} flex flex-wrap gap-4 text-xs text-ink-2`} aria-hidden>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-accent" /> {seriesLabels[0]}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-accent-alt" /> {seriesLabels[1]}
          </span>
        </div>
      )}
      <ol className="space-y-3.5">
        {sorted.map((d) => {
          const provisionalTitle = d.provisional
            ? 'Provisional: a single observation, not a distribution. Latency and rates from one sample cannot be compared with multi-sample medians.'
            : d.thinTargets
              ? `Thin coverage: only ${d.targetCount} target${d.targetCount === 1 ? '' : 's'} back this figure; treat as anecdotal, not a rate.`
              : undefined;
          const qualified = d.provisional || d.thinTargets;
          return (
            <ProviderListRow key={d.provider} slug={d.provider} title={provisionalTitle} className="rounded-sm">
              <div className="grid grid-cols-[8.5rem_1fr] items-center gap-3 sm:grid-cols-[10rem_1fr_minmax(11rem,auto)]">
                <span className="truncate text-sm">
                  <ProviderLabel
                    slug={d.provider}
                    href={`/providers/${d.provider}/`}
                    className={qualified ? '!text-ink-4' : ''}
                  />
                </span>
                <div className="space-y-1">
                  {speedParts ? (
                    <SpeedPartsBar
                      provider={d.provider}
                      fullMs={d.value!}
                      startupMs={d.startupMs ?? null}
                      navMs={d.navMs ?? null}
                      max={max}
                      provisional={d.provisional}
                      provisionalOpacity={0.35}
                      bandLo={d.bandLo}
                      bandHi={d.bandHi}
                      className="h-5"
                      minBarPct={0.5}
                    />
                  ) : (
                    <Bar
                      value={d.value!}
                      bandLo={d.bandLo}
                      bandHi={d.bandHi}
                      max={max}
                      color="var(--accent)"
                      provisional={d.provisional}
                    />
                  )}
                  {compare &&
                    (d.value2 != null ? (
                      speedParts ? (
                        <SpeedPartsBar
                          provider={d.provider}
                          fullMs={d.value2}
                          startupMs={d.startupMs2 ?? null}
                          navMs={d.navMs2 ?? null}
                          max={max}
                          provisional={d.provisional}
                          provisionalOpacity={0.35}
                          bandLo={d.bandLo2}
                          bandHi={d.bandHi2}
                          className="h-5"
                          minBarPct={0.5}
                        />
                      ) : (
                        <Bar
                          value={d.value2}
                          bandLo={d.bandLo2}
                          bandHi={d.bandHi2}
                          max={max}
                          color="var(--accent-alt)"
                          provisional={d.provisional}
                        />
                      )
                    ) : (
                      <p className="text-xs text-ink-4">-- no measurement under load</p>
                    ))}
                </div>
                <div className="num relative col-span-2 text-xs sm:col-span-1">
                  <span className={qualified ? 'text-ink-4' : 'text-ink'}>
                    {d.markNote ? (
                      <HoverNote text={d.markNote} align="end">
                        <span>{format(d.value!)}*</span>
                      </HoverNote>
                    ) : (
                      <>
                        {format(d.value!)}
                        {qualified || d.marked ? '*' : ''}
                      </>
                    )}
                    <span className="text-ink-3"> {unit}</span>
                  </span>
                  <span className="ml-2 text-ink-3">{meta(d, d.n)}</span>
                  {compare && d.value2 != null ? (
                    <span className="ml-2 text-ink-3">
                      →{' '}
                      <span className={qualified ? 'text-ink-4' : 'text-ink-2'}>
                        {d.markNote ? (
                          <HoverNote text={d.markNote} align="end">
                            <span>{format(d.value2)}*</span>
                          </HoverNote>
                        ) : (
                          format(d.value2)
                        )}
                      </span>{' '}
                      (Δ {d.value! !== 0 ? `${(((d.value2 - d.value!) / d.value!) * 100).toFixed(0)}%` : '--'})
                    </span>
                  ) : null}
                </div>
              </div>
            </ProviderListRow>
          );
        })}
      </ol>

      {sorted.length === 0 && (
        <p className="rounded-md border border-line bg-sunken px-4 py-6 text-center text-sm text-ink-2">
          No measured values under the current filters. Loosen the antibot filter or turn off “comparable samples only”
          to see provisional figures.
        </p>
      )}

      {footnotes.map((footnote) => (
        <p key={footnote} className="mt-2 text-xs text-ink-3">
          * {footnote}
        </p>
      ))}

      {(excluded.length > 0 || noValue.length > 0) && (
        <p className="mt-3 text-xs text-ink-3">
          {excluded.length > 0 && (
            <>
              {excluded.length} of {data.length + excluded.length + notBenchmarked.length} providers excluded;
              insufficient samples: {excluded.map((e) => providerName(e.provider)).join(', ')}.{' '}
            </>
          )}
          {noValue.length > 0 && <>No measurement: {noValue.map((d) => providerName(d.provider)).join(', ')}.</>}
        </p>
      )}

      {notBenchmarked.length > 0 && (
        <div className="mt-3 rounded-md border border-line bg-sunken px-3 py-2">
          <p className="text-xs font-medium text-ink-2">Not benchmarked: configuration issue</p>
          <ul className="mt-1 space-y-1">
            {notBenchmarked.map((nb) => (
              <li key={nb.provider} className="text-xs text-ink-3">
                <ProviderLabel slug={nb.provider} href={`/providers/${nb.provider}/`} className="!text-ink-2" /> † ·{' '}
                <details className="inline">
                  <summary className="inline cursor-pointer underline decoration-dotted underline-offset-2">
                    provider failed to run (account/billing/configuration); excluded from scoring
                  </summary>
                  <span className="mt-1 block rounded bg-ground px-2 py-1 text-[11px] break-all text-ink-2">
                    {nb.reason}
                  </span>
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  );
}
