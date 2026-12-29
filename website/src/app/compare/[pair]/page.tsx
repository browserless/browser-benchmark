import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CopyBlockView } from '@/components/CopyBlockView';
import { CopyMarkdownButton } from '@/components/CopyMarkdownButton';
import { PageHeading } from '@/components/PageHeading';
import { FeatureTable, ProductLineup } from '@/components/FeatureTable';
import { StickyFeatureTableWrapper } from '@/components/StickyFeatureHeader';
import { MIN_SAMPLES } from '@/config';
import { buildSummary, findCell, type Concurrency, type Summary, type TargetSet } from '@/lib/aggregate';
import {
  allPairs,
  canonicalPair,
  compareHref,
  isIndexedPair,
  pairRuns,
  pairSlug,
  pairTitle,
  parsePairSlug,
  relatedPairs,
} from '@/lib/compare';
import { pairFaq, pairMetrics, pairPageDescription, pairPageTitle, pairTldr } from '@/lib/compare-copy';
import {
  copyBlockMarkdown,
  featureSourcingCaption,
  MATRIX_GUIDE,
  MATRIX_GUIDE_HEADING,
  pairIntro,
  pairPickSection,
  planListCompact,
  RUN_HISTORY_CAPTION,
  STEALTH_HEADING,
  stealthIntro,
} from '@/lib/compare-page-copy';
import { buildPairMarkdown } from '@/lib/compare-markdown';
import { loadFeatures, providerProducts } from '@/lib/features';
import { antibotName, fmtDate, fmtPct, fmtUsd, providerLogoAlt, providerName } from '@/lib/format';
import { compareHeadToHead, HEAD_TO_HEAD_ROWS } from '@/lib/head-to-head';
import { loadPricing, loadTrack1Releases, preferredTrack1Run, type ProviderPlan } from '@/lib/loader';
import { pageSocial } from '@/lib/metadata';
import { providersAcrossRuns } from '@/lib/provider-profile';
import { githubResultFile } from '@/lib/run-history';
import { SITE_URL } from '@/lib/site';
import { comparePairStructuredData } from '@/lib/structured-data';

/**
 * Static pair pages: /compare/<a>-vs-<b>/. Part 1 is the benchmark head to head from the newest published run
 * that measured both providers; part 2 is features, products and plans from features.json and pricing.json.
 * Only the canonical order is generated; the reverse order is a 301 in website/public/_redirects.
 */

const PENDING_PAIR_ROUTE = 'pending';

export function generateStaticParams() {
  const pairs = allPairs(providersAcrossRuns(loadTrack1Releases()));
  return (pairs.length > 0 ? pairs.map(([a, b]) => pairSlug(a, b)) : [PENDING_PAIR_ROUTE]).map((pair) => ({ pair }));
}

/** The canonical pair for a slug, or null for an unknown or non-canonical slug. */
function resolvePair(slug: string, providers: string[]): [string, string] | null {
  const parsed = parsePairSlug(slug);
  if (!parsed || !providers.includes(parsed[0]) || !providers.includes(parsed[1])) return null;
  const [a, b] = canonicalPair(parsed[0], parsed[1]);
  return a === parsed[0] && b === parsed[1] ? [a, b] : null;
}

export async function generateMetadata({ params }: { params: Promise<{ pair: string }> }): Promise<Metadata> {
  const { pair: slug } = await params;
  const runs = loadTrack1Releases();
  const pair = resolvePair(slug, providersAcrossRuns(runs));
  if (!pair) {
    return { title: 'Comparison not found | Cloud Browser Benchmark', robots: { index: false, follow: false } };
  }
  const [a, b] = pair;
  const shared = pairRuns(runs, a, b);
  const selected = preferredTrack1Run(shared);
  const summary = selected ? buildSummary([selected], loadPricing()) : null;
  const title = pairPageTitle(a, b);
  const description = pairPageDescription(summary, a, b);
  const path = `/compare/${pairSlug(a, b)}/`;
  return {
    title,
    description,
    alternates: { canonical: path },
    // Long-tail pairs are built and linked but stay out of the index until the first wave proves out.
    robots: isIndexedPair(a, b) && shared.length > 0 ? undefined : { index: false, follow: true },
    ...pageSocial({ title, description, path }),
  };
}

function entryPlan(plans: ProviderPlan[]): ProviderPlan | null {
  return plans.find((plan) => !plan.custom && plan.monthlyUsd != null && plan.monthlyUsd > 0) ?? null;
}

function planSummary(plans: ProviderPlan[]) {
  const free = plans.find((plan) => !plan.custom && plan.monthlyUsd === 0);
  const entry = entryPlan(plans);
  const concurrency = plans.flatMap((plan) => (plan.maxConcurrent == null ? [] : [plan.maxConcurrent]));
  return {
    free: free ? `Yes (${free.name})` : plans.length ? 'No' : '--',
    entry: entry
      ? `${fmtUsd(entry.monthlyUsd, 0)} / month (${entry.name})${entry.billedAnnually ? ', billed annually' : ''}`
      : '--',
    concurrency: concurrency.length ? `Up to ${Math.max(...concurrency)} on published plans` : 'Not published',
  };
}

/** A link button in the More comparisons list. */
const MORE_LINK =
  'inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:bg-accent/8 hover:text-ink';

function ProviderBadge({
  provider,
  className = '',
  compact = false,
}: {
  provider: string;
  className?: string;
  /** Drops the logo below the `sm` breakpoint, for table headers that must fit a phone. */
  compact?: boolean;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <img
        src={`/logos/${provider}.png`}
        alt={providerLogoAlt(provider)}
        width={16}
        height={16}
        loading="lazy"
        className={`logo-mono h-4 w-4 shrink-0 rounded-[3px] ${compact ? 'hidden sm:inline-block' : 'inline-block'}`}
      />
      {providerName(provider)}
    </span>
  );
}

function HeadToHeadTable({
  summary,
  a,
  b,
  targetSet,
  concurrency,
}: {
  summary: Summary;
  a: string;
  b: string;
  targetSet: TargetSet;
  concurrency: Concurrency;
}) {
  const cellA = findCell(summary.cells, a, targetSet, concurrency, null);
  const cellB = findCell(summary.cells, b, targetSet, concurrency, null);
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-xs sm:text-sm">
        <caption className="bg-sunken px-3 py-2 text-left text-xs text-ink-3">
          {targetSet === 'protected' ? 'Antibot-protected sites' : 'Baseline sites'}, {concurrency}{' '}
          {concurrency === 1 ? 'session' : 'concurrent sessions'}
        </caption>
        <thead className="bg-sunken text-left text-xs text-ink-3">
          <tr>
            <th scope="col" className="px-1.5 py-2 sm:px-2 font-normal">
              Metric
            </th>
            <th scope="col" className="px-1.5 py-2 sm:px-2 font-normal">
              <ProviderBadge provider={a} compact />
            </th>
            <th scope="col" className="px-1.5 py-2 sm:px-2 font-normal">
              <ProviderBadge provider={b} compact />
            </th>
            <th scope="col" className="px-1.5 py-2 sm:px-2 font-normal">
              Diff
            </th>
          </tr>
        </thead>
        <tbody>
          {HEAD_TO_HEAD_ROWS.map((row) => {
            const { a: ta, b: tb, diff, better } = compareHeadToHead(cellA, cellB, row);
            const cellClass = (side: 'a' | 'b', qualified: boolean) =>
              `num px-1.5 py-2 sm:px-2 ${better === side ? 'font-medium text-[var(--accent)]' : qualified ? 'text-ink-4' : 'text-ink'}`;
            return (
              <tr key={row.label} className="border-t border-line bg-surface">
                <th scope="row" className="px-1.5 py-2 sm:px-2 text-left font-normal text-ink-2">
                  {row.label}
                  {row.unit ? <span className="ml-1 text-xs text-ink-3">({row.unit})</span> : null}
                </th>
                <td className={cellClass('a', ta.qualified)}>
                  {ta.text}
                  {better === 'a' ? ' ●' : ''}
                </td>
                <td className={cellClass('b', tb.qualified)}>
                  {tb.text}
                  {better === 'b' ? ' ●' : ''}
                </td>
                <td className="num px-1.5 py-2 sm:px-2 text-ink-3">{diff}</td>
              </tr>
            );
          })}
          <tr className="border-t border-line bg-surface">
            <th scope="row" className="px-1.5 py-2 sm:px-2 text-left font-normal text-ink-2">
              Sessions measured
            </th>
            {[cellA, cellB].map((cell, index) => (
              <td key={index} className="num px-1.5 py-2 sm:px-2 text-ink-3">
                {cell?.status === 'benchmarked'
                  ? `${cell.completionRate.n} across ${cell.completionRate.targetCount} targets`
                  : '--'}
              </td>
            ))}
            <td className="px-1.5 py-2 sm:px-2" />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export default async function ComparePairPage({ params }: { params: Promise<{ pair: string }> }) {
  const { pair: slug } = await params;
  const runs = loadTrack1Releases();
  const providers = providersAcrossRuns(runs);
  if (slug === PENDING_PAIR_ROUTE && providers.length < 2) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
        <h1 className="font-display text-3xl text-ink">Comparisons are being prepared</h1>
        <a href="/" className="mt-6 inline-block text-sm text-[var(--accent)] hover:underline">
          Return to the benchmark overview
        </a>
      </main>
    );
  }
  const pair = resolvePair(slug, providers);
  if (!pair) notFound();
  const [a, b] = pair;
  const nameA = providerName(a);
  const nameB = providerName(b);
  const title = pairTitle(a, b);

  const shared = pairRuns(runs, a, b);
  const selectedRun = preferredTrack1Run(shared);
  const pricing = loadPricing();
  const summary = selectedRun ? buildSummary([selectedRun], pricing) : null;
  const metrics = summary ? pairMetrics(summary, a, b) : [];
  const features = loadFeatures();
  const plansA = pricing?.plans[a] ?? [];
  const plansB = pricing?.plans[b] ?? [];
  const faqs = pairFaq(summary, features, a, b, plansA, plansB);
  const related = relatedPairs(a, b, providers);
  const history = summary
    ? [...shared].reverse().map((run) => ({ run, metrics: pairMetrics(buildSummary([run], pricing), a, b) }))
    : [];
  const antibots = summary
    ? summary.antibots.map(({ name, targetCount }) => ({
        name,
        targetCount,
        cellA: findCell(summary.cells, a, 'protected', 1, name),
        cellB: findCell(summary.cells, b, 'protected', 1, name),
      }))
    : [];
  const planA = planSummary(plansA);
  const planB = planSummary(plansB);
  const tldr = pairTldr({ summary, metrics, features, a, b, planA, planB });
  const intro = summary ? pairIntro(features, a, b) : null;
  const featureCaption = featureSourcingCaption();
  const stealth = stealthIntro(features, a, b);
  const pick = pairPickSection({ summary, features, a, b, plansA, plansB });
  const historyCaption = history.length > 1 ? RUN_HISTORY_CAPTION : null;

  const pageUrl = `${SITE_URL}/compare/${pairSlug(a, b)}/`;
  const description = pairPageDescription(summary, a, b);
  const markdown = buildPairMarkdown({
    a,
    b,
    title,
    url: pageUrl,
    summary,
    metrics,
    intro,
    matrixGuide: summary ? copyBlockMarkdown(MATRIX_GUIDE) : null,
    historyCaption,
    featureCaption,
    stealthIntro: copyBlockMarkdown(stealth),
    planLists: { a: planListCompact(plansA), b: planListCompact(plansB) },
    pick,
    faqs,
    tldr,
    features,
    planA,
    planB,
    pricingUpdated: pricing?.lastUpdated ?? null,
  });

  const priceOf = (provider: string) => {
    if (!summary) return null;
    const cell = findCell(summary.cells, provider, 'baseline', 1, null);
    return cell?.costAt10MinUsd == null ? null : Number((cell.costAt10MinUsd * 6).toFixed(2));
  };
  const structuredData = comparePairStructuredData({
    title: pairPageTitle(a, b),
    description,
    pageUrl,
    pairTitle: title,
    faqs,
    providers: [a, b].map((provider) => ({
      name: providerName(provider),
      url: `${SITE_URL}/providers/${provider}/`,
      price: priceOf(provider),
    })),
    runDate: summary ? summary.meta.timestamp.slice(0, 10) : null,
  });

  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
      />

      <header className="pt-12 pb-8 sm:pt-16">
        <nav aria-label="Breadcrumb" className="text-sm text-ink-3">
          <a href="/" className="hover:text-ink">
            Home
          </a>
          <span aria-hidden className="mx-2">
            /
          </span>
          <a href="/compare/" className="hover:text-ink">
            Compare
          </a>
          <span aria-hidden className="mx-2">
            /
          </span>
          <span aria-current="page">{title}</span>
        </nav>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {[a, b].map((provider) => (
              <img
                key={provider}
                src={`/logos/${provider}.png`}
                alt={providerLogoAlt(provider)}
                width={48}
                height={48}
                className="logo-mono h-12 w-12 rounded-xl border border-line bg-surface p-1.5"
              />
            ))}
          </div>
          <CopyMarkdownButton
            markdown={markdown}
            llmIntro={`Here is the ${title} page of the Cloud Browser Benchmark (an open comparison of browser automation tools). Help me interpret it, and keep the stated caveats; sample sizes, provisional figures, not-benchmarked providers and Unknown feature entries; intact in any comparison.`}
          />
        </div>
        <h1 className="mt-5 font-display text-3xl text-ink sm:text-4xl">
          {title}: benchmark results, features and pricing
        </h1>
      </header>

      <nav
        aria-label={`${title} page sections`}
        className="sticky top-0 z-20 -mx-4 border-y border-line bg-ground/95 px-4 backdrop-blur sm:-mx-6 sm:px-6"
      >
        <div className="mx-auto flex max-w-6xl gap-5 overflow-x-auto py-3 text-sm whitespace-nowrap text-ink-2">
          {summary ? (
            <a href="#how-measured" className="hover:text-ink">
              Benchmark
            </a>
          ) : null}
          <a href="#features" className="hover:text-ink">
            Features
          </a>
          <a href="#plans" className="hover:text-ink">
            Plans
          </a>
          <a href="#which-should-you-pick" className="hover:text-ink">
            Which to pick
          </a>
          <a href="#faq" className="hover:text-ink">
            FAQ
          </a>
        </div>
      </nav>

      <section aria-labelledby="tldr-heading" className="pt-8">
        <div className="rounded-lg border border-accent/30 bg-accent/5 p-5 sm:p-6">
          <PageHeading id="tldr" label="TL;DR" className="font-display text-2xl text-ink" />
          <dl className="mt-3 grid gap-3 text-sm leading-relaxed sm:grid-cols-[7rem_1fr] sm:gap-x-4">
            {tldr.map((item) => (
              <div key={item.label} className="contents">
                <dt className="font-medium text-ink">{item.label}</dt>
                <dd className="-mt-2 text-ink-2 sm:mt-0">{item.text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 border-t border-line pt-3 text-xs leading-relaxed text-ink-3">
            No overall winner is declared: which fits depends on your workload.{' '}
            <a href="#which-should-you-pick" className="text-[var(--accent)] hover:underline">
              See which to pick
            </a>
            .
          </p>
        </div>
      </section>

      {summary ? (
        <section className="scroll-mt-28 pt-14">
          <PageHeading id="how-measured" label={`How ${title} measured`} className="font-display text-2xl text-ink" />
          {intro ? <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink-2">{intro}</p> : null}
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {metrics.map((metric) => (
              <div key={metric.id} className="rounded-lg border border-line bg-surface p-4">
                <p className="text-xs text-ink-3">{metric.label}</p>
                {(['a', 'b'] as const).map((side) => {
                  const value = metric[side];
                  return (
                    <p key={side} className="mt-2 flex items-baseline justify-between gap-3 text-sm">
                      <ProviderBadge provider={side === 'a' ? a : b} className="text-ink-2" />
                      <span
                        className={`num ${metric.better === side ? 'font-medium text-[var(--accent)]' : 'text-ink'}`}
                      >
                        {value.formatted}
                        {value.provisional && value.value != null ? '*' : ''}
                        {metric.better === side ? ' ●' : ''}
                      </span>
                    </p>
                  );
                })}
              </div>
            ))}
          </div>
          <PageHeading as="h3" label={MATRIX_GUIDE_HEADING} className="mt-10 font-display text-xl text-ink" />
          <CopyBlockView block={MATRIX_GUIDE} className="mt-2" />
          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <HeadToHeadTable summary={summary} a={a} b={b} targetSet="baseline" concurrency={1} />
            <HeadToHeadTable summary={summary} a={a} b={b} targetSet="protected" concurrency={1} />
            <HeadToHeadTable summary={summary} a={a} b={b} targetSet="baseline" concurrency={5} />
            <HeadToHeadTable summary={summary} a={a} b={b} targetSet="protected" concurrency={5} />
          </div>
          <p className="mt-3 text-xs text-ink-3">
            ● marks the better value on each metric. * fewer than {MIN_SAMPLES} observations per target · † not
            benchmarked · -- not measured.
          </p>

          {antibots.length > 0 ? (
            <>
              <PageHeading
                as="h3"
                label="Bypass rate by antibot vendor"
                className="mt-10 font-display text-xl text-ink"
              />
              <div className="mt-4 overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-xs sm:text-sm">
                  <caption className="bg-sunken px-3 py-2 text-left text-xs text-ink-3">
                    Bypass rate by antibot vendor, protected sites, 1 session
                  </caption>
                  <thead className="bg-sunken text-left text-xs text-ink-3">
                    <tr>
                      <th scope="col" className="w-1/3 p-2 sm:p-3 font-normal">
                        Vendor
                      </th>
                      <th scope="col" className="w-1/3 p-2 sm:p-3 font-normal">
                        <ProviderBadge provider={a} compact />
                      </th>
                      <th scope="col" className="w-1/3 p-2 sm:p-3 font-normal">
                        <ProviderBadge provider={b} compact />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {antibots.map(({ name, targetCount, cellA, cellB }) => (
                      <tr key={name} className="border-t border-line bg-surface">
                        <th scope="row" className="p-2 sm:p-3 text-left font-normal text-ink-2">
                          {antibotName(name)}
                          <span className="ml-2 text-xs text-ink-3">
                            {targetCount} {targetCount === 1 ? 'target' : 'targets'}
                          </span>
                        </th>
                        {[cellA, cellB].map((cell, index) => (
                          <td key={index} className="num p-2 sm:p-3 text-ink">
                            {cell?.status === 'benchmarked' && cell.bypassRate.value != null
                              ? `${fmtPct(cell.bypassRate.value, 1)}${cell.sampleProvisional ? '*' : ''}`
                              : cell?.status === 'not_benchmarked'
                                ? '†'
                                : '--'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}

          {history.length > 1 ? (
            <>
              <PageHeading as="h3" label="Run history" className="mt-10 font-display text-xl text-ink" />
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">{RUN_HISTORY_CAPTION}</p>
              <div className="mt-4 overflow-x-auto rounded-lg border border-line">
                <table className="w-full min-w-[48rem] text-sm">
                  <caption className="bg-sunken px-3 py-2 text-left text-xs text-ink-3">
                    Published runs that measured both providers
                  </caption>
                  <thead className="bg-sunken text-left text-xs text-ink-3">
                    <tr>
                      <th scope="col" className="p-3 font-normal">
                        Run
                      </th>
                      {history[0].metrics.map((metric) => (
                        <th key={metric.id} scope="col" className="p-3 font-normal">
                          {metric.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {history.map(({ run, metrics: runMetrics }) => (
                      <tr key={run.fileName} className="border-t border-line bg-surface">
                        <th scope="row" className="num p-3 text-left font-normal text-ink-2">
                          <a href={githubResultFile(run.fileName)} className="hover:underline">
                            {fmtDate(run.meta.timestamp)}
                          </a>
                        </th>
                        {runMetrics.map((metric) => (
                          <td key={metric.id} className="num p-3 text-ink">
                            {nameA} {metric.a.formatted} · {nameB} {metric.b.formatted}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}

          {selectedRun ? (
            <p className="mt-4 text-xs text-ink-3">
              Raw data for this run:{' '}
              <a href={githubResultFile(selectedRun.fileName)} className="text-[var(--accent)] hover:underline">
                {selectedRun.fileName}
              </a>
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="scroll-mt-28 pt-14">
        <PageHeading id="features" label={`${title}: features compared`} className="font-display text-2xl text-ink" />
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">{featureCaption}</p>
        <div className="mt-5 grid gap-6 lg:grid-cols-2">
          {[a, b].map((provider) => (
            <div key={provider}>
              <PageHeading
                as="h3"
                id={`${provider}-products`}
                label={`${providerName(provider)} products`}
                className="font-display text-lg text-ink"
              >
                <ProviderBadge provider={provider} /> products
              </PageHeading>
              <div className="mt-3">
                <ProductLineup provider={provider} products={providerProducts(features, provider)} />
              </div>
            </div>
          ))}
        </div>
        <PageHeading as="h3" label={STEALTH_HEADING} className="mt-8 font-display text-xl text-ink" />
        <CopyBlockView block={stealth} className="mt-2" />
        <div className="mt-6">
          <StickyFeatureTableWrapper providers={[a, b]}>
            <FeatureTable data={features} providers={[a, b]} />
          </StickyFeatureTableWrapper>
        </div>
        <p className="mt-3 text-xs text-ink-3">
          <a href="/compare/#matrix" className="text-[var(--accent)] hover:underline">
            Compare features across all providers →
          </a>
        </p>
      </section>

      <section className="scroll-mt-28 pt-14">
        <PageHeading id="plans" label={`${title}: plans and pricing`} className="font-display text-2xl text-ink" />
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
          From the benchmark pricing snapshot, last updated {pricing?.lastUpdated ?? '--'}. Each provider page has the
          full plan table.
        </p>
        <div className="mt-5 overflow-x-auto rounded-lg border border-line">
          <table className="w-full table-fixed text-sm break-words">
            <caption className="bg-sunken px-3 py-2 text-left text-xs text-ink-3">
              Plans and pricing from the benchmark snapshot
            </caption>
            <thead className="bg-sunken text-left text-xs text-ink-3">
              <tr>
                <th scope="col" className="w-1/3 p-3 font-normal">
                  Plan detail
                </th>
                <th scope="col" className="w-1/3 p-3 font-normal">
                  <ProviderBadge provider={a} />
                </th>
                <th scope="col" className="w-1/3 p-3 font-normal">
                  <ProviderBadge provider={b} />
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['Plans', planListCompact(plansA), planListCompact(plansB)],
                  ['Free tier', planA.free, planB.free],
                  ['Cheapest paid plan', planA.entry, planB.entry],
                  ['Concurrency', planA.concurrency, planB.concurrency],
                ] as const
              ).map(([label, valueA, valueB]) => (
                <tr key={label} className="border-t border-line bg-surface">
                  <th scope="row" className="p-3 text-left font-normal text-ink-2">
                    {label}
                  </th>
                  <td className="num p-3 text-ink">{valueA}</td>
                  <td className="num p-3 text-ink">{valueB}</td>
                </tr>
              ))}
              <tr className="border-t border-line bg-surface">
                <th scope="row" className="p-3 text-left font-normal text-ink-2">
                  Pricing source
                </th>
                {[a, b].map((provider) => {
                  const source = pricing?.source[provider];
                  return (
                    <td key={provider} className="p-3">
                      {source ? (
                        <a
                          href={source}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[var(--accent)] hover:underline"
                        >
                          Pricing page ↗
                        </a>
                      ) : (
                        '--'
                      )}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="scroll-mt-28 pt-14">
        <PageHeading
          id="which-should-you-pick"
          label="Which should you pick?"
          className="font-display text-2xl text-ink"
        />
        {pick.leads.map((lead) => (
          <p key={lead} className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
            {lead}
          </p>
        ))}
        <div className="mt-5 space-y-3 sm:hidden">
          {pick.rows.map((row) => (
            <div key={row.label} className="rounded-lg border border-line bg-surface p-4">
              <p className="text-sm font-medium text-ink">{row.label}</p>
              <p className="mt-3 text-xs text-ink-3">
                <ProviderBadge provider={a} />
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink-2">{row.a}</p>
              <p className="mt-3 text-xs text-ink-3">
                <ProviderBadge provider={b} />
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink-2">{row.b}</p>
            </div>
          ))}
        </div>
        <div className="mt-5 hidden overflow-x-auto rounded-lg border border-line sm:block">
          <table className="w-full text-sm">
            <caption className="bg-sunken px-3 py-2 text-left text-xs text-ink-3">
              Documented differences and measured results for {title}
            </caption>
            <thead className="bg-sunken text-left text-xs text-ink-3">
              <tr>
                <th scope="col" className="w-40 p-3 font-normal">
                  Topic
                </th>
                <th scope="col" className="p-3 font-normal">
                  <ProviderBadge provider={a} />
                </th>
                <th scope="col" className="p-3 font-normal">
                  <ProviderBadge provider={b} />
                </th>
              </tr>
            </thead>
            <tbody>
              {pick.rows.map((row) => (
                <tr key={row.label} className="border-t border-line bg-surface align-top">
                  <th scope="row" className="p-3 text-left font-normal text-ink-2">
                    {row.label}
                  </th>
                  <td className="p-3 leading-relaxed text-ink">{row.a}</td>
                  <td className="p-3 leading-relaxed text-ink">{row.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="scroll-mt-28 pt-14">
        <PageHeading id="faq" label={`${title} FAQ`} className="font-display text-2xl text-ink" />
        <dl className="mt-5 space-y-5">
          {faqs.map((faq) => (
            <div key={faq.question} className="rounded-lg border border-line bg-surface p-4">
              <dt className="font-medium text-ink">{faq.question}</dt>
              <dd className="mt-2">
                <CopyBlockView block={{ lead: faq.lead, bullets: faq.bullets }} />
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="pt-14">
        <PageHeading label="More comparisons" className="font-display text-xl text-ink" />
        <ul className="mt-4 flex flex-wrap gap-2 text-sm">
          {[a, b].map((provider) => (
            <li key={provider}>
              <a href={`/providers/${provider}/`} className={MORE_LINK}>
                <ProviderBadge provider={provider} /> full benchmark
              </a>
            </li>
          ))}
          {related.map(([x, y]) => (
            <li key={pairSlug(x, y)}>
              <a href={compareHref(x, y)} className={MORE_LINK}>
                <ProviderBadge provider={x} />
                <span className="text-xs text-ink-3">vs</span>
                <ProviderBadge provider={y} />
              </a>
            </li>
          ))}
          <li>
            <a href="/compare/" className={MORE_LINK}>
              All comparisons →
            </a>
          </li>
        </ul>
      </section>
    </main>
  );
}
