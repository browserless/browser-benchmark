'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hasFullStealthCoverage, type SlimRow, type Summary, type TargetSet } from '@/lib/aggregate';
import { defaultIndexedPair } from '@/lib/compare';
import { DEFAULT_REGION, rowsDataPath, summaryDataPath, type SummaryWithoutRows } from '@/lib/summary-data';
import { antibotName, fmtDate, formatRunnerRegion } from '@/lib/format';
import { buildMarkdownSummary } from '@/lib/markdown';
import { resolveTargetSetSelection, type GlobalFilters, type TargetSetSelection } from '@/lib/select';
import { AntibotMatrix } from './AntibotMatrix';
import { DegradationTable } from './DegradationTable';
import { CostCard, ReliabilityCard, SpeedCard } from './FamilyCards';
import { HeadToHead } from './HeadToHead';
import { Highlights } from './Highlights';
import { ResultsTable } from './ResultsTable';
import {
  AnchorNav,
  CopyPageButton,
  FailureExplorer,
  FaqSection,
  LeaderSummaries,
  RunHistorySection,
  ScopeStatement,
} from './Sections';
import { LabeledSelect, SectionHeading } from './ui';
import { useUrlState } from './useUrlState';

export interface BenchmarkVersion {
  id: string;
  label: string;
  /** Regions with a published run this month. */
  regions: string[];
}

const KNOWN_REGIONS = ['us-west', 'us-east', 'eu-west'];

/** Fetches JSON from `url` once `enabled`, caching each URL's result (or failure) for the session. */
function useCachedJson<T>(url: string, enabled: boolean) {
  const [loaded, setLoaded] = useState<Record<string, T>>({});
  const [failed, setFailed] = useState<Record<string, true>>({});
  useEffect(() => {
    if (!enabled || url in loaded || failed[url]) return;
    let cancelled = false;
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        return res.json() as Promise<T>;
      })
      .then((data) => {
        if (!cancelled) setLoaded((prev) => ({ ...prev, [url]: data }));
      })
      .catch(() => {
        if (!cancelled) setFailed((prev) => ({ ...prev, [url]: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [url, enabled, loaded, failed]);
  return { data: url in loaded ? loaded[url] : null, failed: !!failed[url] };
}

export function Dashboard({
  versions,
  initial,
}: {
  versions: BenchmarkVersion[];
  initial: { versionId: string; region: string; summary: SummaryWithoutRows };
}) {
  const { params, set, ready } = useUrlState();
  const activeVersion = versions.find((version) => version.id === params.version) ?? versions[0];
  const activeRegion = activeVersion.regions.includes(params.region)
    ? params.region
    : activeVersion.regions.includes(DEFAULT_REGION)
      ? DEFAULT_REGION
      : activeVersion.regions[0];
  const isInitialView = activeVersion.id === initial.versionId && activeRegion === initial.region;
  // The default view is already in the HTML; other views are fetched once the URL has been read.
  const view = useCachedJson<SummaryWithoutRows>(
    summaryDataPath(activeVersion.id, activeRegion),
    ready && !isInitialView,
  );
  // Rows are fetched only after something asks for them (the failure explorer nearing the viewport, or a
  // results-table row being expanded), then for every view shown after that.
  const [rowsWanted, setRowsWanted] = useState(false);
  const requestRows = useCallback(() => setRowsWanted(true), []);
  const rows = useCachedJson<SlimRow[]>(rowsDataPath(activeVersion.id, activeRegion), ready && rowsWanted);
  // While another view loads, keep the last one on screen (dimmed) instead of blanking the page.
  const activeLite = isInitialView ? initial.summary : view.data;
  const lastShown = useRef<SummaryWithoutRows>(initial.summary);
  const lite = activeLite ?? lastShown.current;
  useEffect(() => {
    lastShown.current = lite;
  }, [lite]);
  // Another view's data is on screen: dim it while loading, and keep it dimmed if loading failed.
  const showingStaleView = activeLite == null;
  const viewPending = showingStaleView && !view.failed;
  const rowsReady = !showingStaleView && rows.data != null;
  const summary = useMemo<Summary>(
    () => ({ ...lite, rows: rowsReady && rows.data ? rows.data : [] }),
    [lite, rowsReady, rows.data],
  );
  const hasFullStealth = hasFullStealthCoverage(summary);
  const protectedFrom = summary.protectedMeasuredFrom ? formatRunnerRegion(summary.protectedMeasuredFrom) : null;

  const requestedTargetSet: TargetSetSelection | null =
    params.ts === 'baseline' || params.ts === 'protected' || params.ts === 'compare' ? params.ts : null;
  const filters: GlobalFilters = {
    targetSet: resolveTargetSetSelection(requestedTargetSet, hasFullStealth),
    concurrency: params.conc === '5' || params.conc === 'both' ? (params.conc as '5' | 'both') : '1',
    antibot: summary.antibots.some((a) => a.name === params.ab) ? params.ab : null,
    comparableOnly: params.comp !== '0',
  };

  const onFilters = (u: Partial<GlobalFilters>) => {
    const updates: Record<string, string | null> = {};
    if ('targetSet' in u) updates.ts = u.targetSet ?? null;
    if ('concurrency' in u) updates.conc = u.concurrency === '1' ? null : (u.concurrency ?? null);
    if ('antibot' in u) updates.ab = u.antibot ?? null;
    if ('comparableOnly' in u) updates.comp = u.comparableOnly ? null : '0';
    set(updates);
  };

  const matrixConc = filters.concurrency === '5' ? 5 : 1;
  // Sections that need a single concrete target set fall back to their
  // defaults when the chips are on target-set compare.
  const relTs: TargetSet =
    filters.targetSet === 'baseline' || filters.targetSet === 'protected'
      ? filters.targetSet
      : hasFullStealth
        ? 'protected'
        : 'baseline';
  const fallbackPair = defaultIndexedPair(summary.providers);
  const h2hA = summary.providers.includes(params.pa) ? params.pa : (fallbackPair?.[0] ?? summary.providers[0]);
  const h2hB = summary.providers.includes(params.pb) ? params.pb : (fallbackPair?.[1] ?? summary.providers[1]);
  const h2hConc = params.pc === '5' ? 5 : params.pc === '1' ? 1 : matrixConc;

  const copyMarkdown = () =>
    buildMarkdownSummary(
      summary,
      {
        targetSet: relTs,
        concurrency: matrixConc,
        antibot: filters.antibot,
        comparableOnly: filters.comparableOnly,
      },
      `target set ${filters.targetSet ?? 'per-section default'}, concurrency ${filters.concurrency}, antibot ${filters.antibot ? antibotName(filters.antibot) : 'all'}, comparable samples only: ${filters.comparableOnly ? 'on' : 'off'}.`,
      typeof window !== 'undefined' ? window.location.href : '',
    );

  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      {/* Header (§4.2) */}
      <header className="pt-14 pb-6 sm:pt-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-4xl text-ink sm:text-5xl">Cloud Browser Benchmark</h1>
            <p className="mt-3 max-w-2xl text-lg text-ink-2 sm:text-xl">
              An open comparison of browser automation tools
            </p>
          </div>
          <CopyPageButton getMarkdown={copyMarkdown} disabled={showingStaleView} />
        </div>
      </header>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p
          aria-busy={viewPending}
          className={`flex flex-wrap items-center gap-x-2 text-sm text-ink-3 ${showingStaleView ? 'opacity-60 transition-opacity' : ''}`}
        >
          <span>
            Last updated{' '}
            <span className="num text-ink-2">
              {fmtDate(summary.meta.targetedRecoveryReview?.latestMeasurementAt ?? summary.meta.timestamp)}
            </span>
          </span>
          <span aria-hidden>·</span>
          <span>
            Region: <span className="text-ink-2">{formatRunnerRegion(summary.meta.region)}</span>
          </span>
          {summary.meta.targetSnapshot && (
            <>
              <span aria-hidden>·</span>
              <span>
                Target snapshot:{' '}
                <span className="num text-ink-2">
                  {summary.meta.targetSnapshot.month} · {summary.meta.targetSnapshot.snapshotHash.slice(0, 12)}
                </span>
              </span>
            </>
          )}
          {protectedFrom && (
            <>
              <span aria-hidden>·</span>
              <span>
                Protected targets measured from <span className="text-ink-2">{protectedFrom}</span>
              </span>
            </>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <LabeledSelect
            label="Region"
            options={KNOWN_REGIONS.map((region) => {
              const label = formatRunnerRegion(region);
              const inVersion = activeVersion.regions.includes(region);
              const anywhere = versions.some((version) => version.regions.includes(region));
              return {
                value: region,
                label: inVersion ? label : anywhere ? `${label} (no run this version)` : `${label} (coming soon)`,
                disabled: !inVersion,
                title: inVersion
                  ? undefined
                  : anywhere
                    ? `No ${label} run in this version`
                    : `${label} results are coming soon`,
              };
            })}
            value={activeRegion}
            onChange={(region: string) => set({ region: region === DEFAULT_REGION ? null : region })}
          />
          <LabeledSelect
            label="Version"
            options={versions.map((version) => ({ value: version.id, label: version.label }))}
            value={activeVersion.id}
            onChange={(version: string) => set({ version: version === versions[0].id ? null : version })}
          />
        </div>
      </div>

      {(viewPending || view.failed) && (
        <p role="status" className="mt-4 text-right text-sm text-ink-3">
          {view.failed
            ? `Couldn't load ${activeVersion.label} · ${formatRunnerRegion(activeRegion)}. Reload the page to try again.`
            : `Loading ${activeVersion.label} · ${formatRunnerRegion(activeRegion)}…`}
        </p>
      )}

      <div aria-busy={viewPending} className={showingStaleView ? 'opacity-60 transition-opacity' : undefined}>
        <div className="mt-8">
          <ScopeStatement />
        </div>

        <div className="mt-12">
          <Highlights summary={summary} />
        </div>

        <hr className="mt-12 border-line" />

        <div className="lg:flex lg:items-start lg:gap-10">
          <AnchorNav />

          <div className="mt-8 min-w-0 flex-1 space-y-20">
            {/* Speed (§4.8) */}
            <section>
              <SectionHeading id="speed" title="Speed" />
              <SpeedCard summary={summary} filters={filters} onChange={onFilters} />
            </section>

            {/* Reliability (§4.6) */}
            <section>
              <SectionHeading id="reliability" title="Reliability" />
              <ReliabilityCard summary={summary} filters={filters} onChange={onFilters} />
            </section>

            {/* Antibot matrix (§4.7) */}
            <section>
              <SectionHeading id="antibot" title="Antibot matrix">
                <span className="text-xs text-ink-3">
                  protected targets · concurrency {matrixConc}
                  {protectedFrom ? ` · measured from ${protectedFrom}` : ''}
                </span>
              </SectionHeading>
              {hasFullStealth ? (
                <div className="rounded-lg border border-line bg-surface p-5 sm:p-6">
                  <p className="mb-2 max-w-3xl text-sm text-ink-2">
                    Bypass rate per provider against each antibot vendor. Category coverage can vary by published run,
                    so every cell states the measured target count it rests on. Click a vendor column to sort by it.
                  </p>
                  <p className="mb-3 max-w-3xl text-xs text-ink-3">
                    <span className="font-medium tracking-wide text-ink-2 uppercase">Why this matters: </span>
                    Your workload is impacted by how well a browser automation tool does against the antibot vendors on
                    your sites, not its average across all of them. A provider with a strong overall score can still be
                    blocked by the vendor that stands between you and your data. Click a vendor&apos;s column to rank
                    providers on just that vendor.
                  </p>
                  <AntibotMatrix summary={summary} concurrency={matrixConc} comparableOnly={filters.comparableOnly} />
                </div>
              ) : (
                <div className="rounded-lg border border-line bg-surface p-5 text-sm text-ink-3 sm:p-6">
                  Full-stealth measurements are not included in this regional run. Select a full-coverage run to view
                  the antibot matrix.
                </div>
              )}
            </section>

            {/* Cost (§4.9) */}
            <section>
              <SectionHeading id="cost" title="Cost" />
              <CostCard summary={summary} filters={filters} onChange={onFilters} />
            </section>

            {/* Concurrency degradation (§4.10) */}
            <section>
              <SectionHeading id="concurrency" title="Concurrency: degradation under load">
                <span className="text-xs text-ink-3">{relTs} targets · concurrency 1 → 5</span>
              </SectionHeading>
              <div className="rounded-lg border border-line bg-surface p-5 sm:p-6">
                <p className="mb-2 max-w-3xl text-sm text-ink-2">
                  How much worse each provider gets when five sessions run at once, the thing agent fleets actually hit.
                </p>
                <p className="mb-3 max-w-3xl text-xs text-ink-3">
                  <span className="font-medium tracking-wide text-ink-2 uppercase">Why this matters: </span>
                  Nobody runs one browser at a time in production. An automated browser provider that is fast in
                  isolated tests but degrades badly at five concurrent sessions will be slower and flakier at your real
                  fleet size. This table is the closest predictor of that.
                </p>
                <DegradationTable
                  summary={summary}
                  targetSet={relTs}
                  antibot={filters.antibot}
                  comparableOnly={filters.comparableOnly}
                />
              </div>
            </section>

            {/* Head-to-head (§4.12) */}
            <section>
              <SectionHeading id="head-to-head" title="Head-to-head" />
              <div className="rounded-lg border border-line bg-surface p-5 sm:p-6">
                <HeadToHead
                  summary={summary}
                  targetSet={relTs}
                  concurrency={h2hConc}
                  a={h2hA}
                  b={h2hB}
                  onChange={(u) =>
                    set({
                      pa: u.a ?? h2hA,
                      pb: u.b ?? h2hB,
                      pc: u.concurrency != null ? String(u.concurrency) : (params.pc ?? null),
                    })
                  }
                />
              </div>
            </section>

            {/* Leader summaries + full table (§4.13, §4.14) */}
            <section>
              <SectionHeading id="table" title="Full results" />
              <div className="mb-4">
                <LeaderSummaries
                  summary={summary}
                  ctx={{
                    targetSet: relTs,
                    concurrency: matrixConc,
                    antibot: filters.antibot,
                    comparableOnly: filters.comparableOnly,
                  }}
                />
              </div>
              <ResultsTable
                summary={summary}
                rowsReady={rowsReady}
                rowsFailed={rows.failed}
                onNeedRows={requestRows}
                params={params}
                setParams={set}
              />
            </section>

            <FailureExplorer
              summary={summary}
              rowsReady={rowsReady}
              rowsFailed={rows.failed}
              onNeedRows={requestRows}
            />
            <FaqSection summary={summary} />
            <RunHistorySection summary={summary} />
          </div>
        </div>
      </div>
    </main>
  );
}
