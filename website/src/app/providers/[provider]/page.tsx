import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ComparePicker } from '@/components/ComparePicker';
import { FeatureTable, ProductLineup } from '@/components/FeatureTable';
import { ProviderListRow, ProviderTableRow } from '@/components/ui';
import { MIN_SAMPLES } from '@/config';
import { githubResultFile } from '@/lib/run-history';
import { SITE_URL } from '@/lib/site';
import { compareHref, pairTitle } from '@/lib/compare';
import { featureCoverage, loadFeatures, providerProducts } from '@/lib/features';
import { buildSummary, findCell, type Concurrency, type Summary, type TargetSet } from '@/lib/aggregate';
import {
  antibotName,
  fmtDate,
  fmtDurationMs,
  fmtPct,
  fmtUsd,
  formatRunnerRegion,
  providerLogoAlt,
  providerName,
} from '@/lib/format';
import { pageSocial } from '@/lib/metadata';
import { loadPricing, loadTrack1Releases, preferredTrack1Run } from '@/lib/loader';
import {
  providerAntibotMetrics,
  providerComparisonSummary,
  providerFaq,
  providerMetrics,
  providersAcrossRuns,
  providerPageRuns,
  providerRegionLatencies,
  runsForProvider,
  type ProviderMetric,
} from '@/lib/provider-profile';

/** Static, data-driven provider pages with identical treatment for every provider. */

const PENDING_PROVIDER_ROUTE = 'pending';

export function generateStaticParams() {
  const providers = providersAcrossRuns(loadTrack1Releases());
  return (providers.length > 0 ? providers : [PENDING_PROVIDER_ROUTE]).map((provider) => ({ provider }));
}

export async function generateMetadata({ params }: { params: Promise<{ provider: string }> }): Promise<Metadata> {
  const { provider } = await params;
  const providerRuns = providerPageRuns(loadTrack1Releases(), provider);
  if (provider === PENDING_PROVIDER_ROUTE && providerRuns.length === 0) {
    return { title: 'Provider results pending | Browser Benchmark', robots: { index: false, follow: false } };
  }
  if (providerRuns.length === 0) return { title: 'Provider not found | Browser Benchmark' };
  const summary = buildSummary([providerRuns[0]], loadPricing());
  const name = providerName(provider);
  const title = `${name}: Speed, Reliability & Pricing`;
  const description = `${name} benchmark history, latest available results, and rankings for protected-site bypass, browser speed, infrastructure reliability, and pricing. Compare ${name} with ${summary.providers.length - 1} browser providers.`;
  const socialTitle = `${name} benchmark results`;
  const socialDescription = `${name} browser infrastructure results, rankings, pricing, and competitor comparisons from the Cloud Browser Benchmark, maintained by Browserless.`;
  return {
    title,
    description,
    alternates: { canonical: `/providers/${provider}/` },
    ...pageSocial({
      title: socialTitle,
      description: socialDescription,
      path: `/providers/${provider}/`,
    }),
  };
}

function rankLabel(metric: ProviderMetric): string {
  if (metric.rank == null) return 'Not ranked';
  return `${metric.tied ? 'Tied ' : ''}#${metric.rank} of ${metric.total}`;
}

function homeChartHref(metric: ProviderMetric): string {
  switch (metric.id) {
    case 'bypass':
      return '/#reliability-bypass';
    case 'speed':
      return '/#speed-fullRoundTrip';
    case 'failure':
      return '/#reliability-failures';
    case 'price':
      return '/#cost-atScale';
  }
}

interface MetricSeriesItem {
  provider: string;
  metric: ProviderMetric;
}

function MetricComparisonChart({
  metric,
  provider,
  series,
}: {
  metric: ProviderMetric;
  provider: string;
  series: MetricSeriesItem[];
}) {
  const measured = series
    .filter((item) => item.metric.value != null)
    .sort(
      (a, b) =>
        (a.metric.rank ?? Number.POSITIVE_INFINITY) - (b.metric.rank ?? Number.POSITIVE_INFINITY) ||
        a.provider.localeCompare(b.provider),
    );
  const scaleMax = metric.id === 'bypass' ? 1 : Math.max(...measured.map((item) => item.metric.value ?? 0), 0);
  const chartHref = homeChartHref(metric);

  return (
    <figure className="group relative cursor-pointer rounded-lg border border-line bg-surface p-5 transition-colors hover:border-accent/60">
      <a
        href={chartHref}
        aria-label={`View the full ${metric.label} chart on the benchmark homepage`}
        className="absolute inset-0 z-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
      />
      <figcaption className="pointer-events-none relative z-10 flex items-start justify-between gap-5 border-b border-line pb-4">
        <div>
          <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">{metric.shortLabel}</p>
          <h2 className="mt-1 text-base font-medium text-ink">{metric.label}</h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-3">
            {metric.description}.{' '}
            <span className="text-ink-2">{metric.direction === 'higher' ? 'Higher' : 'Lower'} is better.</span>
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`num text-lg ${metric.provisional ? 'text-ink-4' : 'text-ink'}`}>
            {metric.formatted}
            {metric.provisional && metric.value != null ? '*' : ''}
          </p>
          <p className={`num mt-0.5 text-xs ${metric.rank === 1 ? 'text-[var(--accent)]' : 'text-ink-3'}`}>
            {rankLabel(metric)}
          </p>
        </div>
      </figcaption>

      <ol
        className="pointer-events-none relative z-10 mt-4 space-y-2.5"
        aria-label={`${metric.label} provider ranking`}
      >
        {measured.map((item) => {
          const isCurrent = item.provider === provider;
          const width =
            scaleMax === 0 ? 1.5 : Math.min(Math.max(((item.metric.value ?? 0) / scaleMax) * 100, 1.5), 100);
          return (
            <ProviderListRow
              key={item.provider}
              slug={item.provider}
              className={`pointer-events-auto grid grid-cols-[7.5rem_minmax(0,1fr)_4.75rem] items-center gap-3 rounded px-2 py-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)_5.25rem] ${
                isCurrent ? 'bg-accent/8' : ''
              }`}
            >
              <a
                href={`/providers/${item.provider}/`}
                aria-current={isCurrent ? 'page' : undefined}
                className={`flex min-w-0 items-center gap-2 text-xs hover:underline ${
                  isCurrent ? 'font-medium text-ink' : 'text-ink-2'
                }`}
              >
                <span className="num w-3 shrink-0 text-[10px] text-ink-4">{item.metric.rank}</span>
                <img
                  src={`/logos/${item.provider}.png`}
                  alt={providerLogoAlt(item.provider)}
                  width={16}
                  height={16}
                  className="logo-mono h-4 w-4 shrink-0 rounded-[3px]"
                />
                <span className="truncate">{providerName(item.provider)}</span>
              </a>
              <div className="h-2.5 overflow-hidden rounded-full bg-sunken">
                <div
                  className={`h-full rounded-full ${isCurrent ? 'bg-accent' : 'bg-ink-4/35'}`}
                  style={{ width: `${width}%` }}
                  role="img"
                  aria-label={`${providerName(item.provider)}: ${item.metric.formatted}`}
                />
              </div>
              <span className={`num text-right text-xs ${isCurrent ? 'font-medium text-ink' : 'text-ink-3'}`}>
                {item.metric.formatted}
                {item.metric.provisional ? '*' : ''}
              </span>
            </ProviderListRow>
          );
        })}
      </ol>

      <div className="pointer-events-none relative z-10 mt-4 flex items-center gap-4 border-t border-line pt-3 text-[10px] text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-full bg-accent" aria-hidden />
          {providerName(provider)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-full bg-ink-4/35" aria-hidden />
          Other providers
        </span>
        <span className="ml-auto text-[var(--accent)]">Full chart →</span>
      </div>
    </figure>
  );
}

interface MetricHistoryPoint {
  timestamp: string;
  fileName: string;
  metric: ProviderMetric;
}

function MetricTrendChart({
  metric,
  provider,
  points,
}: {
  metric: ProviderMetric;
  provider: string;
  points: MetricHistoryPoint[];
}) {
  const measured = points.filter((point) => point.metric.value != null);
  const values = measured.map((point) => point.metric.value as number);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const plotWidth = 560;
  const plotHeight = 132;
  const insetX = 12;
  const insetY = 16;
  const span = maxValue - minValue;
  const coordinates = measured.map((point, index) => ({
    point,
    x: measured.length === 1 ? plotWidth / 2 : insetX + (index / (measured.length - 1)) * (plotWidth - insetX * 2),
    y:
      span === 0
        ? plotHeight / 2
        : insetY + ((maxValue - (point.metric.value as number)) / span) * (plotHeight - insetY * 2),
  }));
  const linePath = coordinates.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
  const areaPath =
    coordinates.length > 1
      ? `${linePath} L ${coordinates.at(-1)!.x} ${plotHeight - insetY} L ${coordinates[0].x} ${plotHeight - insetY} Z`
      : '';
  const first = measured[0];
  const latest = measured.at(-1);
  const chartHref = homeChartHref(metric);

  return (
    <figure className="group relative cursor-pointer rounded-lg border border-line bg-surface p-5 transition-colors hover:border-accent/60">
      <a
        href={chartHref}
        aria-label={`View the full ${metric.label} chart on the benchmark homepage`}
        className="absolute inset-0 z-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
      />
      <figcaption className="pointer-events-none relative z-10 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">{metric.shortLabel}</p>
          <h3 className="mt-1 text-sm font-medium text-ink">{metric.label}</h3>
          <p className="mt-0.5 text-[10px] text-ink-3">
            {metric.direction === 'higher' ? 'Higher' : 'Lower'} is better
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="num text-base text-ink">{latest?.metric.formatted ?? '--'}</p>
          <p className="num mt-0.5 text-[10px] text-ink-3">{latest ? rankLabel(latest.metric) : 'Not ranked'}</p>
        </div>
      </figcaption>

      {coordinates.length > 0 ? (
        <svg
          viewBox={`0 0 ${plotWidth} ${plotHeight}`}
          className="pointer-events-none relative z-10 mt-4 h-32 w-full overflow-visible"
          role="img"
          aria-label={`${providerName(provider)} ${metric.label} across ${coordinates.length} published ${
            coordinates.length === 1 ? 'run' : 'runs'
          }`}
        >
          {[insetY, plotHeight / 2, plotHeight - insetY].map((y) => (
            <line
              key={y}
              x1={insetX}
              y1={y}
              x2={plotWidth - insetX}
              y2={y}
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
          ))}
          {areaPath ? <path d={areaPath} fill="var(--accent)" opacity="0.08" /> : null}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
          {coordinates.map(({ point, x, y }) => (
            <circle
              key={point.fileName}
              cx={x}
              cy={y}
              r="5"
              fill="var(--surface)"
              stroke="var(--accent)"
              strokeWidth="3"
            >
              <title>
                {fmtDate(point.timestamp)}: {point.metric.formatted}, {rankLabel(point.metric)}
              </title>
            </circle>
          ))}
        </svg>
      ) : (
        <div className="pointer-events-none relative z-10 mt-4 flex h-32 items-center justify-center rounded bg-sunken text-xs text-ink-3">
          No measured history
        </div>
      )}

      <div className="pointer-events-none relative z-10 mt-3 flex items-center justify-between gap-3 border-t border-line pt-3 text-[10px] text-ink-3">
        <span>{first ? fmtDate(first.timestamp) : 'No first run'}</span>
        <span>
          {measured.length} measured {measured.length === 1 ? 'run' : 'runs'}
        </span>
        <span className="text-right">
          {latest ? fmtDate(latest.timestamp) : 'No latest run'} ·{' '}
          <span className="text-[var(--accent)]">Full chart →</span>
        </span>
      </div>
      <ul className="sr-only">
        {measured.map((point) => (
          <li key={point.fileName}>
            {fmtDate(point.timestamp)}: {point.metric.formatted}, {rankLabel(point.metric)}
          </li>
        ))}
      </ul>
    </figure>
  );
}

function ScopeCard({
  summary,
  provider,
  targetSet,
  concurrency,
}: {
  summary: Summary;
  provider: string;
  targetSet: TargetSet;
  concurrency: Concurrency;
}) {
  const cell = findCell(summary.cells, provider, targetSet, concurrency, null);
  if (!cell) return null;
  const provisional = cell.sampleProvisional;
  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      <h3 className="text-sm font-medium text-ink">
        {targetSet === 'baseline' ? 'Baseline' : 'Protected'} · concurrency {concurrency}{' '}
        <span className="text-xs font-normal text-ink-3">({concurrency === 1 ? 'isolated' : 'under load'})</span>
      </h3>
      {cell.status === 'not_benchmarked' ? (
        <div className="mt-3 text-sm text-ink-2">
          <p>† Not benchmarked: configuration issue. Excluded from all scoring.</p>
          <p className="mt-2 rounded bg-ground px-2 py-1 text-xs break-all text-ink-3">{cell.harnessError}</p>
        </div>
      ) : (
        <dl className="num mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {(
            [
              ['Bypass rate', fmtPct(cell.bypassRate.value, 1)],
              ['Failure rate', fmtPct(cell.failureRate.value, 1)],
              ['Completion', fmtPct(cell.completionRate.value, 1)],
              ['Session ready', fmtDurationMs(cell.sessionReadyMs.value)],
              ['Navigation', fmtDurationMs(cell.navigationMs.value)],
              ['Round trip', fmtDurationMs(cell.fullRoundTripMs.value)],
              ['Consistency σ', fmtDurationMs(cell.consistencyMs.value)],
              ['List rate, 10 min', cell.costAt10MinUsd == null ? '--' : fmtUsd(cell.costAt10MinUsd, 3)],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-ink-3">{label}</dt>
              <dd className={provisional ? 'text-ink-4' : 'text-ink'}>
                {value}
                {provisional && value !== '--' ? '*' : ''}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-3 text-xs text-ink-3">
        n={cell.maxSampleSize || '--'} per target · {cell.bypassRate.targetCount} targets
        {provisional && cell.status === 'benchmarked' ? ` · provisional: below n=${MIN_SAMPLES}` : ''}
      </p>
    </section>
  );
}

/** Renders one provider's latest metrics with both runner and provider geography. */
export default async function ProviderPage({ params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const runs = loadTrack1Releases();
  const publishedProviderRuns = providerPageRuns(runs, provider);
  if (provider === PENDING_PROVIDER_ROUTE && publishedProviderRuns.length === 0) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
        <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Provider results</p>
        <h1 className="mt-2 font-display text-3xl text-ink">October results are being prepared</h1>
        <p className="mt-4 text-sm leading-relaxed text-ink-2">
          Provider pages will be generated after the complete regional benchmark passes validation, redaction, and
          provenance checks.
        </p>
        <a href="/" className="mt-6 inline-block text-sm text-[var(--accent)] hover:underline">
          Return to the benchmark overview
        </a>
      </main>
    );
  }
  if (publishedProviderRuns.length === 0) notFound();
  const selectedRun = preferredTrack1Run(publishedProviderRuns)!;
  const pricing = loadPricing();
  const summary = buildSummary([selectedRun], pricing);
  const isLatestProviderRun = selectedRun.fileName === runsForProvider(runs, provider)[0].fileName;
  // A release spans several regional runs; a provider measured from only one region is still current. Runs are
  // grouped by publication month, as elsewhere on the site, since a new run can reuse an older target snapshot.
  const latestMonth = runs[0]?.meta.timestamp.slice(0, 7);
  const latestReleaseRuns = runs.filter((run) => run.meta.timestamp.slice(0, 7) === latestMonth);
  const latestOverallIncludesProvider = latestReleaseRuns.some((run) =>
    run.rows.some((row) => row.provider === provider),
  );
  const hasHistory = publishedProviderRuns.length > 1;
  const regionLatencies = providerRegionLatencies(runs, provider, selectedRun);

  const name = providerName(provider);
  const comparisonSummary = providerComparisonSummary(
    summary,
    provider,
    isLatestProviderRun ? undefined : `latest complete published run containing ${name}`,
  );
  const rows = summary.rows.filter((row) => row.provider === provider);
  const runnerRegions = [...new Set(rows.map((row) => row.runnerRegion))].sort();
  const providerRegions = [...new Set(rows.flatMap((row) => (row.providerRegion ? [row.providerRegion] : [])))];
  const endpoints = [...new Set(rows.flatMap((row) => (row.browserlessWsEndpoint ? [row.browserlessWsEndpoint] : [])))];
  const providerDestination = endpoints.length
    ? endpoints.join(', ')
    : providerRegions.length
      ? providerRegions.join(', ')
      : 'provider default';
  const metrics = providerMetrics(summary, provider);
  const antibots = providerAntibotMetrics(summary, provider);
  const faqs = providerFaq(summary, provider);
  const plans = summary.pricing?.plans[provider] ?? [];
  const assumedPlan = summary.pricing?.assumedPlan[provider] ?? null;
  const pricingSource = summary.pricing?.source[provider] ?? null;
  const comparisonProviders = [provider, ...summary.providers.filter((candidate) => candidate !== provider)];
  const features = loadFeatures();
  const coverage = featureCoverage(features, provider);
  const compareWith = providersAcrossRuns(runs).filter((candidate) => candidate !== provider);
  const comparisonMetrics = new Map(
    comparisonProviders.map((candidate) => [candidate, providerMetrics(summary, candidate)]),
  );
  const comparisonSeries = new Map(
    metrics.map((metric) => [
      metric.id,
      comparisonProviders.map((candidate) => ({
        provider: candidate,
        metric: comparisonMetrics.get(candidate)!.find((candidateMetric) => candidateMetric.id === metric.id)!,
      })),
    ]),
  );
  const historySnapshots = hasHistory
    ? [...publishedProviderRuns].reverse().map((run) => ({
        timestamp: run.meta.timestamp,
        fileName: run.fileName,
        // Priced like the selected run, so history and current figures share one price table.
        metrics: providerMetrics(buildSummary([run], pricing), provider),
      }))
    : [];
  const metricHistory = metrics.map((metric) => ({
    metric,
    points: historySnapshots.map((snapshot) => ({
      timestamp: snapshot.timestamp,
      fileName: snapshot.fileName,
      metric: snapshot.metrics.find((candidate) => candidate.id === metric.id)!,
    })),
  }));
  const scopes: { targetSet: TargetSet; concurrency: Concurrency }[] = [
    { targetSet: 'baseline', concurrency: 1 },
    { targetSet: 'baseline', concurrency: 5 },
    { targetSet: 'protected', concurrency: 1 },
    { targetSet: 'protected', concurrency: 5 },
  ];
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Dataset',
        name: `${name} browser provider benchmark`,
        description: comparisonSummary,
        url: `${SITE_URL}/providers/${provider}/`,
        license: 'https://spdx.org/licenses/MIT.html',
        creator: { '@type': 'Organization', name: 'Browserless', url: 'https://www.browserless.io' },
        isAccessibleForFree: true,
        dateModified: summary.meta.timestamp,
        measurementTechnique: 'Repeated browser sessions across baseline and antibot-protected web targets',
        variableMeasured: metrics.map((metric) => ({
          '@type': 'PropertyValue',
          name: metric.label,
          value: metric.formatted,
        })),
      },
      {
        '@type': 'FAQPage',
        mainEntity: faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: { '@type': 'Answer', text: faq.answer },
        })),
      },
    ],
  };

  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
      />

      <header className="pt-12 pb-8 sm:pt-16">
        <nav aria-label="Breadcrumb" className="text-sm text-ink-3">
          <a href="/" className="hover:text-ink">
            Browser providers
          </a>
          <span aria-hidden className="mx-2">
            /
          </span>
          <span aria-current="page">{name}</span>
        </nav>
        <div className="mt-5 flex items-start gap-4">
          <img
            src={`/logos/${provider}.png`}
            alt={providerLogoAlt(provider)}
            width={56}
            height={56}
            className="logo-mono h-14 w-14 rounded-xl border border-line bg-surface p-1.5"
          />
          <div>
            <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Provider benchmark</p>
            <h1 className="mt-1 font-display text-3xl text-ink sm:text-4xl">{name}</h1>
          </div>
        </div>
        <p className="mt-5 max-w-4xl text-base leading-relaxed text-ink-2">{comparisonSummary}</p>
        <p className="mt-3 text-xs text-ink-3">
          {isLatestProviderRun ? 'Latest run' : 'Latest complete run'}{' '}
          <span className="num">{fmtDate(summary.meta.timestamp)}</span> · {rows.length} result rows · runner region{' '}
          {runnerRegions.map(formatRunnerRegion).join(', ')} · provider destination{' '}
          <span className="num">{providerDestination}</span> · compared with {summary.providers.length - 1} providers ·{' '}
          {publishedProviderRuns.length} published {publishedProviderRuns.length === 1 ? 'run' : 'runs'} from this
          origin
        </p>
        {!latestOverallIncludesProvider ? (
          <p className="mt-4 max-w-4xl rounded-lg border border-accent/30 bg-accent/8 px-4 py-3 text-sm leading-relaxed text-ink-2">
            Historical profile: {name} was not included in the latest overall benchmark on{' '}
            <span className="num">{fmtDate(runs[0].meta.timestamp)}</span>. This page remains available and uses the
            preferred available published run containing {name}.
          </p>
        ) : null}
      </header>

      <nav
        aria-label={`${name} page sections`}
        className="sticky top-0 z-20 -mx-4 border-y border-line bg-ground/95 px-4 backdrop-blur sm:-mx-6 sm:px-6"
      >
        <div className="mx-auto flex max-w-6xl gap-5 overflow-x-auto py-3 text-sm whitespace-nowrap text-ink-2">
          <a href="#overview" className="hover:text-ink">
            Overview
          </a>
          {hasHistory ? (
            <a href="#history" className="hover:text-ink">
              History
            </a>
          ) : null}
          <a href="#competitors" className="hover:text-ink">
            Competitors
          </a>
          <a href="#antibot" className="hover:text-ink">
            Antibot
          </a>
          {regionLatencies.length > 1 ? (
            <a href="#regions" className="hover:text-ink">
              Regions
            </a>
          ) : null}
          <a href="#features" className="hover:text-ink">
            Features
          </a>
          <a href="#pricing" className="hover:text-ink">
            Pricing
          </a>
          <a href="#results" className="hover:text-ink">
            Results
          </a>
          <a href="#faq" className="hover:text-ink">
            FAQ
          </a>
        </div>
      </nav>

      <section id="overview" className="scroll-mt-28 pt-10">
        <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">At a glance</p>
        <h2 className="mt-1 font-display text-2xl text-ink">How {name} compares</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
          Each chart ranks the provider cohort from {name}&apos;s latest available run. Bar length represents the
          reported value; the selected provider is highlighted.
        </p>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {metrics.map((metric) => (
            <MetricComparisonChart
              key={metric.id}
              metric={metric}
              provider={provider}
              series={comparisonSeries.get(metric.id)!}
            />
          ))}
        </div>
        {metrics.some((metric) => metric.provisional) ? (
          <p className="mt-3 text-xs text-ink-3">
            * Provisional: backed by fewer than {MIN_SAMPLES} observations per target.
          </p>
        ) : null}
      </section>

      {hasHistory ? (
        <section id="history" className="scroll-mt-28 pt-14">
          <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Run history</p>
          <h2 className="mt-1 font-display text-2xl text-ink">{name} performance over time</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
            Trends use every published Track 1 run containing {name}, ordered from oldest to newest. Rankings are
            recalculated against the provider cohort present in each run.
          </p>
          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            {metricHistory.map(({ metric, points }) => (
              <MetricTrendChart key={metric.id} metric={metric} provider={provider} points={points} />
            ))}
          </div>
        </section>
      ) : null}

      <section id="competitors" className="scroll-mt-28 pt-14">
        <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Competitive view</p>
        <h2 className="mt-1 font-display text-2xl text-ink">{name} vs. other browser providers</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
          The current provider stays at the top for orientation; each metric carries its independent rank. Lower is
          better for speed, failure rate, and price. Higher is better for bypass rate.
        </p>
        <div className="mt-5 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[48rem] text-sm">
            <thead className="bg-sunken text-left text-xs text-ink-3">
              <tr>
                <th scope="col" className="p-3 font-normal">
                  Provider
                </th>
                <th scope="col" className="p-3 font-normal">
                  Protected bypass
                </th>
                <th scope="col" className="p-3 font-normal">
                  Full round trip
                </th>
                <th scope="col" className="p-3 font-normal">
                  Failure rate
                </th>
                <th scope="col" className="p-3 font-normal">
                  List price / hour
                </th>
              </tr>
            </thead>
            <tbody>
              {comparisonProviders.map((candidate) => {
                const candidateMetrics = comparisonMetrics.get(candidate)!;
                return (
                  <ProviderTableRow
                    key={candidate}
                    slug={candidate}
                    className={`border-t border-line ${candidate === provider ? 'bg-accent/8' : 'bg-surface'}`}
                  >
                    <th scope="row" className="p-3 text-left font-normal">
                      <a
                        href={`/providers/${candidate}/`}
                        aria-current={candidate === provider ? 'page' : undefined}
                        className="inline-flex items-center gap-2 font-medium text-ink hover:underline"
                      >
                        <img
                          src={`/logos/${candidate}.png`}
                          alt={providerLogoAlt(candidate)}
                          width={18}
                          height={18}
                          className="logo-mono h-4.5 w-4.5 rounded-[3px]"
                        />
                        {providerName(candidate)}
                      </a>
                    </th>
                    {candidateMetrics.map((metric) => (
                      <td key={metric.id} className="num p-3 text-ink-2">
                        <span className="text-ink">
                          {metric.formatted}
                          {metric.provisional && metric.value != null ? '*' : ''}
                        </span>
                        <span className="ml-2 text-xs text-ink-3">{rankLabel(metric)}</span>
                      </td>
                    ))}
                  </ProviderTableRow>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section id="antibot" className="scroll-mt-28 pt-14">
        <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Stealth breakdown</p>
        <h2 className="mt-1 font-display text-2xl text-ink">{name} bypass rate by antibot vendor</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
          Vendor-specific results reveal where a provider&apos;s stealth stack is strongest. Thin cells are shown as
          target counts rather than treated as broad conclusions.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {antibots.map((antibot) => (
            <section key={antibot.slug} className="rounded-lg border border-line bg-surface p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-medium text-ink">{antibotName(antibot.slug)}</h3>
                <span className="num text-xs text-ink-3">
                  {antibot.rank == null
                    ? 'Not ranked'
                    : `${antibot.tied ? 'Tied ' : ''}#${antibot.rank} of ${antibot.total}`}
                </span>
              </div>
              <p className={`num mt-3 text-xl ${antibot.provisional ? 'text-ink-4' : 'text-ink'}`}>
                {fmtPct(antibot.value, 1)}
                {antibot.provisional && antibot.value != null ? '*' : ''}
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
                <div className="h-full rounded-full bg-accent" style={{ width: `${(antibot.value ?? 0) * 100}%` }} />
              </div>
              <p className="mt-2 text-xs text-ink-3">
                {antibot.targetCount} protected target{antibot.targetCount === 1 ? '' : 's'} in this run
              </p>
            </section>
          ))}
        </div>
      </section>

      {regionLatencies.length > 1 ? (
        <section id="regions" className="scroll-mt-28 pt-14">
          <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Latency by origin</p>
          <h2 className="mt-1 font-display text-2xl text-ink">{name} latency by region</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
            Baseline targets at concurrency 1, measured from each runner origin in this version. Latency is a
            client-to-provider round trip, so origins are shown side by side, never ranked or averaged together.
          </p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {regionLatencies.map((entry) => (
              <section key={entry.region} className="rounded-lg border border-line bg-surface p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-medium text-ink">{formatRunnerRegion(entry.region)}</h3>
                  <span className="num text-xs text-ink-3">{fmtDate(entry.timestamp)}</span>
                </div>
                <dl className="mt-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-xs text-ink-3">Median session ready</dt>
                    <dd className={`num text-sm ${entry.provisional ? 'text-ink-4' : 'text-ink'}`}>
                      {fmtDurationMs(entry.sessionReadyMs)}
                      {entry.provisional && entry.sessionReadyMs != null ? '*' : ''}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-xs text-ink-3">Median full round trip</dt>
                    <dd className={`num text-sm ${entry.provisional ? 'text-ink-4' : 'text-ink'}`}>
                      {fmtDurationMs(entry.fullRoundTripMs)}
                      {entry.provisional && entry.fullRoundTripMs != null ? '*' : ''}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-ink-3">
                  Provider destination: <span className="num">{entry.providerDestination ?? 'provider default'}</span>
                </p>
              </section>
            ))}
          </div>
        </section>
      ) : null}

      <section id="features" className="scroll-mt-28 pt-14">
        <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Products and features</p>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="mt-1 font-display text-2xl text-ink">{name} features and products</h2>
          <a href="/compare/#matrix" className="text-xs text-[var(--accent)] hover:underline">
            Compare all providers →
          </a>
        </div>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
          What {name} offers, from its own docs and pricing pages. Each entry links to its source and the date it was
          checked. Unknown means we have not confirmed it yet, not that {name} lacks it. {coverage.known} of{' '}
          {coverage.total} features confirmed so far.
        </p>
        <div className="mt-5">
          <ProductLineup provider={provider} products={providerProducts(features, provider)} />
        </div>
        <div className="mt-5 rounded-lg border border-line bg-surface p-4">
          <ComparePicker provider={provider} others={compareWith} />
          <p className="mt-5 text-xs text-ink-3">Or go straight to a comparison</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {compareWith.map((other) => (
              <li key={other}>
                <a
                  href={compareHref(provider, other, '#features')}
                  aria-label={pairTitle(provider, other)}
                  className="inline-flex items-center gap-2 rounded-md border border-line bg-sunken px-3 py-1.5 text-sm text-ink-2 transition-colors hover:border-accent/40 hover:bg-accent/8 hover:text-ink"
                >
                  <span className="text-xs text-ink-3">vs</span>
                  <img
                    src={`/logos/${other}.png`}
                    alt={providerLogoAlt(other)}
                    width={16}
                    height={16}
                    className="logo-mono h-4 w-4 rounded-[3px]"
                  />
                  {providerName(other)}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-5">
          <FeatureTable data={features} providers={[provider]} />
        </div>
      </section>

      <section id="pricing" className="scroll-mt-28 pt-14">
        <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Commercial context</p>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="mt-1 font-display text-2xl text-ink">{name} pricing snapshot</h2>
          {pricingSource ? (
            <a
              href={pricingSource}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[var(--accent)] hover:underline"
            >
              Provider pricing source ↗
            </a>
          ) : null}
        </div>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
          Published plan prices and concurrency ceilings from the benchmark pricing snapshot, last updated{' '}
          {summary.pricing?.lastUpdated ?? '--'}. The benchmark ran on {assumedPlan ?? 'an unspecified plan'}.
        </p>
        {plans.length > 0 ? (
          <div className="mt-5 overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="bg-sunken text-left text-xs text-ink-3">
                <tr>
                  <th scope="col" className="p-3 font-normal">
                    Plan
                  </th>
                  <th scope="col" className="p-3 font-normal">
                    Monthly price
                  </th>
                  <th scope="col" className="p-3 font-normal">
                    Maximum concurrency
                  </th>
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => (
                  <tr
                    key={plan.name}
                    className={`border-t border-line ${plan.name === assumedPlan ? 'bg-accent/8' : 'bg-surface'}`}
                  >
                    <th scope="row" className="p-3 text-left font-medium text-ink">
                      {plan.name}
                      {plan.name === assumedPlan ? (
                        <span className="ml-2 rounded-full border border-accent/40 px-2 py-0.5 text-[10px] font-normal text-[var(--accent)] uppercase">
                          Benchmarked
                        </span>
                      ) : null}
                    </th>
                    <td className="num p-3 text-ink-2">
                      {plan.custom
                        ? 'Custom'
                        : plan.monthlyUsd == null
                          ? '--'
                          : `${fmtUsd(plan.monthlyUsd, 0)} / month${plan.billedAnnually ? ', billed annually' : ''}`}
                    </td>
                    <td className="num p-3 text-ink-2">{plan.maxConcurrent ?? 'Not published'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-5 rounded-lg border border-line bg-surface p-4 text-sm text-ink-2">
            No plan table is available for this provider.
          </p>
        )}
        <p className="mt-3 text-xs leading-relaxed text-ink-3">
          Plan fees, included credits, and measured usage are separate concepts. The headline hourly rate is the
          normalized standard-browser list price and excludes stealth add-ons.
        </p>
      </section>

      <section className="pt-14">
        <h2 className="font-display text-2xl text-ink">All benchmark scopes</h2>
        <p className="mt-2 max-w-3xl text-sm text-ink-2">
          Baseline and protected workloads, both isolated and under load. These are the aggregate cells behind the
          summary above.
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {scopes.map((scope) => (
            <ScopeCard
              key={`${scope.targetSet}-${scope.concurrency}`}
              summary={summary}
              provider={provider}
              {...scope}
            />
          ))}
        </div>
      </section>

      <section id="results" className="scroll-mt-28 pt-14">
        <h2 className="font-display text-2xl text-ink">{name} per-target results</h2>
        <p className="mt-2 max-w-3xl text-sm text-ink-2">
          Every target behind the aggregate figures, including failures and blocks. Nothing is silently removed from
          this table.
        </p>
        <div className="mt-5 max-h-[40rem] overflow-auto rounded-lg border border-line">
          <table className="w-full min-w-[56rem] text-xs">
            <thead className="sticky top-0 bg-sunken text-left text-ink-3">
              <tr>
                <th scope="col" className="p-2 font-normal">
                  Target
                </th>
                <th scope="col" className="p-2 font-normal">
                  Set / antibot
                </th>
                <th scope="col" className="p-2 font-normal">
                  Conc.
                </th>
                <th scope="col" className="p-2 font-normal">
                  n
                </th>
                <th scope="col" className="p-2 font-normal">
                  Round trip median
                </th>
                <th scope="col" className="p-2 font-normal">
                  Bypass
                </th>
                <th scope="col" className="p-2 font-normal">
                  Status
                </th>
                <th scope="col" className="p-2 font-normal">
                  Error
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.target}-${row.concurrency}-${index}`} className="border-t border-line align-top">
                  <td className="p-2">
                    <a href={row.url} target="_blank" rel="noopener noreferrer" className="text-ink-2 hover:underline">
                      {row.target}
                    </a>
                  </td>
                  <td className="p-2 text-ink-3">
                    {row.targetSet}
                    {row.antibot ? ` / ${antibotName(row.antibot)}` : ''}
                  </td>
                  <td className="num p-2">{row.concurrency}</td>
                  <td className="num p-2">{row.sampleSize}</td>
                  <td className="num p-2">
                    {row.allFailed
                      ? '--'
                      : fmtDurationMs(
                          row.fullRoundTrip?.medianMs ??
                            row.iterations.find((iteration) => !iteration.failed)?.fullRoundTripMs ??
                            null,
                        )}
                  </td>
                  <td className="num p-2">{fmtPct(row.bypassRate)}</td>
                  <td className="p-2 text-ink-3">
                    {row.status === 'harness_error'
                      ? '† not benchmarked'
                      : row.status === 'blocked'
                        ? 'blocked'
                        : row.status === 'infra_failure'
                          ? 'infra failure'
                          : 'ok'}
                  </td>
                  <td className="max-w-[22rem] p-2 break-all text-ink-3">{row.errorMessages[0] ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-ink-3">
          Results:{' '}
          <a className="text-[var(--accent)] hover:underline" href={githubResultFile(summary.fileName)}>
            {summary.fileName}
          </a>
        </p>
      </section>

      <section id="faq" className="scroll-mt-28 pt-14">
        <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Frequently asked questions</p>
        <h2 className="mt-1 font-display text-2xl text-ink">About {name}</h2>
        <div className="mt-5 divide-y divide-line rounded-lg border border-line bg-surface">
          {faqs.map((faq) => (
            <details key={faq.question} className="group p-5">
              <summary className="cursor-pointer list-none font-medium text-ink marker:hidden">
                {faq.question}
                <span aria-hidden className="float-right text-ink-3 group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 max-w-4xl text-sm leading-relaxed text-ink-2">{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}
