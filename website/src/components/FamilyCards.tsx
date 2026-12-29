'use client';

import type { ReactNode } from 'react';
import { hasFullStealthCoverage, type Summary, type TargetSet } from '@/lib/aggregate';
import { COST_MIN_SESSION_S } from '@/config';
import { antibotName, fmtMs, fmtPct, fmtUsd, fmtUsdPerHour, formatRunnerRegion } from '@/lib/format';
import { METRICS, selectChart, type GlobalFilters, type TargetSetSelection } from '@/lib/select';
import { MetricCard } from './MetricCard';
import { RankBarChart, type BarDatum } from './RankBarChart';
import { ChipRow } from './ui';
import { CostProjector } from './CostProjector';

/**
 * The three ranking families (§4.6, §4.8, §4.9). Each is one metric card
 * with tabs; never blended into a composite score.
 */

function scopeSuffix(ts: TargetSetSelection, ab: string | null, summary: Summary): string {
  if (ts === 'compare') return 'Baseline (no stealth) vs Protected (stealth) targets';
  const abLabel =
    ts === 'protected' && ab
      ? `, ${antibotName(ab)} targets only (${summary.antibots.find((a) => a.name === ab)?.targetCount ?? 0} target${(summary.antibots.find((a) => a.name === ab)?.targetCount ?? 0) === 1 ? '' : 's'})`
      : '';
  return `${ts === 'baseline' ? 'Baseline (open) targets' : 'Protected (antibot-defended) targets'}${abLabel}`;
}

const TS_COMPARE_LABELS: [string, string] = ['Baseline · no stealth', 'Protected · antibot-defended'];

function concLabel(conc: GlobalFilters['concurrency'], ts?: TargetSetSelection): string {
  if (ts === 'compare') return conc === '5' ? 'concurrency 5 (under load)' : 'concurrency 1 (isolated)';
  if (conc === 'both') return 'concurrency 1 (isolated) vs 5 (under load)';
  return conc === '1' ? 'concurrency 1 (isolated)' : 'concurrency 5 (under load)';
}

function coverageSentence(coverage?: string): string {
  return coverage ? ` ${coverage}.` : '';
}

function attachSpeedParts(data: BarDatum[], startup: BarDatum[], nav: BarDatum[]): BarDatum[] {
  const startupBy = new Map(startup.map((d) => [d.provider, d]));
  const navBy = new Map(nav.map((d) => [d.provider, d]));
  return data.map((d) => ({
    ...d,
    startupMs: startupBy.get(d.provider)?.value ?? null,
    navMs: navBy.get(d.provider)?.value ?? null,
    startupMs2: startupBy.get(d.provider)?.value2 ?? null,
    navMs2: navBy.get(d.provider)?.value2 ?? null,
  }));
}

function SegmentChips({
  filters,
  onChange,
  summary,
  targetSet,
  defaultTargetSet,
}: {
  filters: GlobalFilters;
  onChange: (u: Partial<GlobalFilters>) => void;
  summary: Summary;
  /** The target set this chart actually shows, with "Default" resolved to the chart's own default. */
  targetSet: TargetSetSelection;
  /** What "Default" means for this chart when the run has full-stealth coverage. */
  defaultTargetSet: TargetSet;
}) {
  const hasFullStealth = hasFullStealthCoverage(summary);
  // Without full-stealth coverage every chart falls back to baseline (resolveTargetSetSelection).
  const shownDefault = hasFullStealth ? defaultTargetSet : 'baseline';
  return (
    <>
      <ChipRow
        label="Target set"
        active={filters.targetSet ?? 'auto'}
        onChange={(id) => onChange({ targetSet: id === 'auto' ? null : (id as TargetSetSelection) })}
        options={[
          { id: 'auto', label: 'Default', title: `This chart's default: ${shownDefault} targets` },
          { id: 'baseline', label: 'Baseline' },
          {
            id: 'protected',
            label: 'Protected',
            disabled: !hasFullStealth,
            title: hasFullStealth ? undefined : 'Full-stealth targets are not included in this regional run.',
          },
          {
            id: 'compare',
            label: 'Compare',
            disabled: !hasFullStealth,
            title: hasFullStealth
              ? 'Baseline (no stealth) vs protected (stealth), side by side'
              : 'Full-stealth targets are not included in this regional run.',
          },
        ]}
      />
      <ChipRow
        label="Concurrency"
        active={filters.targetSet === 'compare' && filters.concurrency === 'both' ? '1' : filters.concurrency}
        onChange={(id) => onChange({ concurrency: id as GlobalFilters['concurrency'] })}
        options={[
          { id: '1', label: '1 · isolated' },
          { id: '5', label: '5 · under load' },
          {
            id: 'both',
            label: 'Compare',
            disabled: filters.targetSet === 'compare',
            title:
              filters.targetSet === 'compare'
                ? 'Concurrency compare is unavailable while comparing target sets.'
                : undefined,
          },
        ]}
      />
      {/* Baseline targets carry no antibot, so the filter only shows where it can change the chart. */}
      {targetSet === 'protected' && (
        <ChipRow
          label="Antibot"
          active={filters.antibot ?? 'all'}
          onChange={(id) => onChange({ antibot: id === 'all' ? null : id })}
          options={antibotOptions(summary)}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

/** Antibot filter options: one per antibot, with "All" (the default) last so it sits at the end of the group. */
function antibotOptions(summary: Summary) {
  return [
    ...summary.antibots.map((a) => ({
      id: a.name,
      label: `${antibotName(a.name)} · ${a.targetCount}`,
      title: `${a.targetCount} target${a.targetCount === 1 ? '' : 's'} behind ${antibotName(a.name)}`,
    })),
    { id: 'all', label: 'All' },
  ];
}

export function ReliabilityCard({
  summary,
  filters,
  onChange,
}: {
  summary: Summary;
  filters: GlobalFilters;
  onChange: (u: Partial<GlobalFilters>) => void;
}) {
  const ts: TargetSetSelection = filters.targetSet ?? 'protected';
  const protectedFrom =
    ts !== 'baseline' && summary.protectedMeasuredFrom ? formatRunnerRegion(summary.protectedMeasuredFrom) : null;
  const provenanceNote = protectedFrom
    ? `This run's region did not measure protected targets: they are benchmarked from a single origin so stealth results stay comparable across regions. Protected-target bars here show the ${protectedFrom} run from the same version.`
    : null;
  // One entry per standalone chart (§4.6) — stacked below, not tab-switched, so every reliability metric is
  // visible on scroll at once.
  const configs = [
    {
      id: 'bypass' as const,
      metric: METRICS.bypassRate,
      title: 'Mean bypass rate',
      direction: 'higher' as const,
      descriptor: 'Share of sessions the antibot did not block · Higher is better',
      definitionTitle: 'What bypass rate measures',
      definition:
        'For each target, the benchmark code records whether the expected page content appeared. bypassRate is reachedContent ÷ n per target, equivalently 1 − blockedRate − failureRate. The bar is the unweighted mean across the filtered targets. Blocked is distinct from failed: a timeout or 503 is an infrastructure failure and is charged to the failure metric, not here.',
      whyItMatters:
        'If your workload touches protected sites, bypass rate is the ceiling on everything else: a blocked session delivers nothing, regardless of how fast or cheap it was. These browser automation platforms, ranked by reliability, let you compare providers based on the vendors that actually guard your target sites (use the antibot chips), not just the overall mean.',
      notes: [
        'Sessions where every iteration failed for infrastructure reasons also carry bypassRate = 0, indistinguishable from a real block by that figure alone. This is deliberate, per the benchmark source (providers/runner.ts): bypassRate counts only iterations that reached real content, out of every iteration checked, so a failure and a block both zero it out the same way. Read it alongside the failure-rate chart below, which is where infrastructure failures are actually charged, to tell the two apart per target.',
        'Baseline targets have no antibot; their bypass rate mostly reflects content assertions passing.',
      ],
    },
    {
      id: 'failures' as const,
      metric: METRICS.failureRate,
      title: 'Mean infrastructure failure rate',
      direction: 'lower' as const,
      descriptor: 'Timeouts, 503s, dropped sessions, nothing to do with antibot · Lower is better',
      definitionTitle: 'What failure rate measures',
      definition:
        'The share of iterations per target that failed for infrastructure or setup reasons (e.g., navigation timeouts, 5xx responses, or dropped connections), averaged across the filtered targets. Sessions defeated by an antibot are counted in blocked/bypass separately.',
      whyItMatters:
        'Failure rate is a retry tax you will pay on every workload, including easily opened sites. It compounds at scale; a 2% failure rate on a million sessions is twenty thousand retries, plus the queueing and alerting logic you will have to build around them.',
      notes: [
        'Providers whose errors indicate account, billing, or configuration problems are excluded from this metric entirely and listed as “not benchmarked” below the ranking.',
      ],
    },
    {
      id: 'completion' as const,
      metric: METRICS.completionRate,
      title: 'Session completion',
      direction: 'higher' as const,
      descriptor: 'Share of targets where at least one iteration completed · Higher is better',
      definitionTitle: 'What session completion measures',
      definition:
        'The share of target rows where allFailed is false, so at least one iteration produced a usable session. A headless browser provider can complete sessions yet still be blocked by the antibot. Completion measures infrastructure viability, not stealth.',
      whyItMatters:
        'Completion is the base requirement: can the provider reliably hand you a working session? An automated browser provider with low completion needs babysitting, regardless of how well it performs. Factor that operational overhead into any price comparison.',
      notes: [],
    },
  ];

  return (
    <div className="space-y-6">
      {configs.map((config) => {
        const sel = selectChart(
          summary,
          ts,
          filters.concurrency,
          filters.antibot,
          filters.comparableOnly,
          config.metric,
        );
        const scope = `${scopeSuffix(ts, filters.antibot, summary)}${protectedFrom ? ` · measured from ${protectedFrom}` : ''}`;
        return (
          <MetricCard
            key={config.id}
            id={`reliability-${config.id}`}
            title={config.title}
            descriptor={`${config.descriptor} · ${scope} · ${concLabel(filters.concurrency, ts)}`}
            coverage={sel.coverage}
            coverageDetail={sel.coverageDetail}
            chips={
              <SegmentChips
                filters={filters}
                onChange={onChange}
                summary={summary}
                targetSet={ts}
                defaultTargetSet="protected"
              />
            }
            definitionTitle={config.definitionTitle}
            definition={config.definition}
            whyItMatters={config.whyItMatters}
            moreNotes={provenanceNote ? [provenanceNote, ...config.notes] : config.notes}
          >
            <RankBarChart
              data={sel.data}
              excluded={sel.excluded}
              notBenchmarked={sel.notBenchmarked}
              format={(v) => fmtPct(v)}
              unit=""
              direction={config.direction}
              compare={sel.compare}
              seriesLabels={ts === 'compare' ? TS_COMPARE_LABELS : undefined}
              domainMax={1}
              ariaLabel={`${config.title}, ${scope}, ${concLabel(filters.concurrency, ts)}.${coverageSentence(sel.coverage)}`}
            />
          </MetricCard>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------

export function SpeedCard({
  summary,
  filters,
  onChange,
}: {
  summary: Summary;
  filters: GlobalFilters;
  onChange: (u: Partial<GlobalFilters>) => void;
}) {
  const ts: TargetSetSelection = filters.targetSet ?? 'baseline';
  const srLabel =
    filters.concurrency === '1'
      ? 'isolated cold start'
      : filters.concurrency === '5'
        ? 'under load (includes queueing and contention, not an isolated cold start)'
        : 'isolated vs under load';
  // One entry per standalone chart (§4.8) — stacked below, not tab-switched, so every speed metric is
  // visible on scroll at once.
  const configs = [
    {
      id: 'sessionReady' as const,
      metric: METRICS.sessionReady,
      title: `Median session-ready time: ${srLabel}`,
      descriptor: 'Time until the browser session is usable · Lower is better',
      definitionTitle: 'What session-ready measures',
      definition:
        'Milliseconds from session request until the provider hands back a usable headless browser, median per target, then the median across the filtered targets. At concurrency 1, every measurement is an isolated cold start. At concurrency 5, it includes queueing and contention under load – these two measure different things when it comes to browser automation benchmarking for speed and accuracy.',
      whyItMatters:
        'If you spin up a fresh managed browser per task, the usual process for agents and job queues, session-ready time is added to every single task. At thousands of tasks a day, a one-second difference in cold starts is the difference between keeping up with a queue and falling behind it.',
      notes: ['Bars carry a band of ± the median per-target standard deviation where a distribution exists.'],
    },
    {
      id: 'navigation' as const,
      metric: METRICS.navigation,
      title: 'Median navigation time',
      descriptor: 'Time to get the page once a session exists · Lower is better',
      definitionTitle: 'What navigation measures',
      definition:
        'Milliseconds from navigation start to the target page settling, once a session already exists. Median per target, then the median across the filtered targets. This isolates network path and page-load handling from session provisioning.',
      whyItMatters:
        'Once a browser session exists, you pay for navigation time per page. For crawl- or scrape-heavy workloads that visit many pages per session, it multiplies faster than cold-start time and dominates total runtime.',
      notes: [],
    },
    {
      id: 'fullRoundTrip' as const,
      metric: METRICS.fullRoundTrip,
      title: 'Median full round trip',
      descriptor: 'End to end: session request through page content verified · Lower is better',
      definitionTitle: 'What full round trip measures',
      definition:
        'Milliseconds for the complete cycle – request a session, navigate, and verify the expected content – median per target, then the median across the filtered targets. It is this number that an agent workload waits on.',
      whyItMatters:
        'This metric is the one your users or agents actually wait for, end to end. Divide your task volume by it to estimate throughput per concurrent worker, and therefore how many concurrent sessions (and how much spend) a given workload really needs.',
      notes: [],
    },
    {
      id: 'consistency' as const,
      metric: METRICS.consistency,
      title: 'Round-trip consistency (σ)',
      descriptor: 'Standard deviation of full round trip · Lower is better',
      definitionTitle: 'What consistency measures',
      definition:
        "The median per-target standard deviation of full round-trip time. An automated browser provider with a good median but high variance will regularly hand an agent its worst case; predictability is what agent workloads break on. It's only computable where a provider has a real distribution (n > 1), so single-sample providers show no value here.",
      whyItMatters:
        'Automation runs on timeouts. A headless automation provider with a good median but high variance will regularly hand you its worst case, blowing timeouts and causing intermittent, hard-to-debug failures. For agent workloads, predictability is often worth more than a faster median.',
      notes: [],
    },
  ];

  return (
    <div className="space-y-6">
      {configs.map((config) => {
        const sel = selectChart(
          summary,
          ts,
          filters.concurrency,
          filters.antibot,
          filters.comparableOnly,
          config.metric,
        );
        const speedParts = config.id === 'fullRoundTrip';
        const chartData = speedParts
          ? attachSpeedParts(
              sel.data,
              selectChart(
                summary,
                ts,
                filters.concurrency,
                filters.antibot,
                filters.comparableOnly,
                METRICS.sessionReady,
              ).data,
              selectChart(summary, ts, filters.concurrency, filters.antibot, filters.comparableOnly, METRICS.navigation)
                .data,
            )
          : sel.data;
        return (
          <MetricCard
            key={config.id}
            id={`speed-${config.id}`}
            title={config.title}
            descriptor={`${config.descriptor} · ${scopeSuffix(ts, filters.antibot, summary)} · ${concLabel(filters.concurrency, ts)}`}
            coverage={sel.coverage}
            coverageDetail={sel.coverageDetail}
            chips={
              <SegmentChips
                filters={filters}
                onChange={onChange}
                summary={summary}
                targetSet={ts}
                defaultTargetSet="baseline"
              />
            }
            definitionTitle={config.definitionTitle}
            definition={config.definition}
            whyItMatters={config.whyItMatters}
            moreNotes={config.notes}
          >
            <RankBarChart
              data={chartData}
              excluded={sel.excluded}
              notBenchmarked={sel.notBenchmarked}
              format={fmtMs}
              unit="ms"
              direction="lower"
              compare={sel.compare}
              seriesLabels={
                ts === 'compare' ? TS_COMPARE_LABELS : ['Concurrency 1 · isolated', 'Concurrency 5 · under load']
              }
              ariaLabel={`${config.title}, ${scopeSuffix(ts, filters.antibot, summary)}.${coverageSentence(sel.coverage)}`}
              speedParts={speedParts}
            />
          </MetricCard>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * The persistent cost note, phrased from what the run actually measured.
 * List price per hour is always a base rate (no add-ons); the projected
 * per-1,000 figures fold in whatever stealth add-ons the harness captured.
 */
function costNote(summary: Summary): string {
  const measured = [
    summary.proxyGbMeasured ? 'residential proxy bandwidth' : null,
    summary.captchaSolvesMeasured ? 'CAPTCHA solving' : null,
  ].filter(Boolean) as string[];
  if (measured.length === 0) {
    return 'Cost figures price the standard browser session only; stealth add-ons like proxy bandwidth and CAPTCHA solving are not measured in this run and are excluded from every figure.';
  }
  return `List price per browser hour is a published base rate and excludes stealth add-ons. The projected per-1,000 figures price each session for at least ${COST_MIN_SESSION_S} seconds, and on protected targets fold in the stealth add-ons the benchmark measured this run (${measured.join(' and ')}). Where a provider's proxy bandwidth wasn't recorded, its stealth cost uses the other providers' median on the same targets and is marked estimated.`;
}

export function CostCard({
  summary,
  filters,
  onChange,
}: {
  summary: Summary;
  filters: GlobalFilters;
  onChange: (u: Partial<GlobalFilters>) => void;
}) {
  const pricingCount = summary.providersWithPricing.length;
  const note = costNote(summary);

  // Cost-specific chips: concurrency always; antibot only for the stealth chart (baseline targets carry
  // none). No target-set chip — each chart below owns its own target set instead.
  function costChips(showAntibot: boolean) {
    return (
      <>
        <ChipRow
          label="Concurrency"
          active={filters.concurrency}
          onChange={(id) => onChange({ concurrency: id as GlobalFilters['concurrency'] })}
          options={[
            { id: '1', label: '1 · isolated' },
            { id: '5', label: '5 · under load' },
            { id: 'both', label: 'Compare' },
          ]}
        />
        {showAntibot && (
          <ChipRow
            label="Antibot"
            active={filters.antibot ?? 'all'}
            onChange={(id) => onChange({ antibot: id === 'all' ? null : id })}
            options={antibotOptions(summary)}
          />
        )}
      </>
    );
  }

  // One entry per standalone chart (§4.9) — stacked below, not tab-switched. Each owns its own target set
  // (standard = baseline, stealth = protected).
  const configs = [
    {
      id: 'atScale' as const,
      targetSet: 'baseline' as TargetSet,
      metric: METRICS.costAtScale,
      title: 'Cost per browser hour: published list price',
      descriptor: 'Published base rate per hour of browser time · Lower is better',
      definitionTitle: 'What cost per browser hour measures',
      definition:
        "Each provider's published pricing applied to a fixed-duration session, expressed per hour of browser time; a constant per provider, independent of how fast the provider ran these targets. It prices the plain browser only: stealth capabilities such as residential proxies and CAPTCHA solving bill separately, so this list rate is identical for standard and stealth. This is the only figure here that compares price directly across providers, and it is never averaged across rows.",
      whyItMatters:
        "Use this number for browser automation tool budget comparisons: the same fixed hour of browser time priced at each provider's published rate. It's useful when your session length is dictated by your workload. Remember that it excludes the stealth add-ons a protected-site workload also buys (see the stealth chart below).",
      notes: [
        note,
        "Derived from the benchmark's 10-minute-normalized session price × 6: a unit conversion, not a new measurement.",
        'Pricing schema v' +
          summary.meta.pricingSchemaVersion +
          ', last updated ' +
          summary.meta.pricingLastUpdated +
          '.',
      ],
      format: (v: number) => fmtUsdPerHour(v),
      unit: 'USD / browser-hour',
      chips: undefined as ReactNode,
      compare: false,
      antibot: null as string | null,
    },
    {
      id: 'standard' as const,
      targetSet: 'baseline' as TargetSet,
      metric: METRICS.costAsMeasured,
      title: `Cost per 1,000 sessions (standard): projected at ${COST_MIN_SESSION_S}+ s per session`,
      descriptor: `No stealth · Projected, not a literal 1,000-session run · Each session priced for at least ${COST_MIN_SESSION_S} s`,
      definitionTitle: 'What this projection means',
      definition: `A projection, not a measured total: 1,000 sessions on the open (baseline) targets at each provider's at-scale rate, with every session priced for the longer of its measured duration and ${COST_MIN_SESSION_S} seconds, rounded the way the provider bills. Benchmark sessions are a single page load (about 2-8 s), so the minimum keeps the figure close to a real workload. No 1,000-session run was performed, no plan fees are included, and no stealth add-ons apply on open targets.`,
      whyItMatters: `List price isn't what you pay: billing increments, per-session minimums and creation fees all change what a session costs. Pricing a ${COST_MIN_SESSION_S}-second session captures those for a realistic workload. For the full monthly bill, including plan fees and included usage, use the spend projector below.`,
      notes: [note],
      format: (v: number) => fmtUsd(v, 2),
      unit: 'USD / 1k sessions',
      chips: costChips(false),
      compare: true,
      antibot: null as string | null,
    },
    {
      id: 'stealth' as const,
      targetSet: 'protected' as TargetSet,
      metric: METRICS.costAsMeasured,
      title: 'Cost per 1,000 sessions (stealth): projected, with measured add-ons',
      descriptor: `Each session priced for at least ${COST_MIN_SESSION_S} s, plus the stealth add-ons the benchmark captured`,
      definitionTitle: 'What the stealth projection adds',
      definition:
        "The same per-1,000 projection as the standard chart above, but on the protected targets and folding in the stealth add-ons the benchmark measured this run (residential proxy bandwidth, and CAPTCHA solving where applicable) on top of session time. This is the closest figure to what a real protected-site workload pays. Where a provider's proxy bandwidth wasn't recorded (Browserless's October BrowserQL sessions), its proxy cost uses the other providers' median on the same targets and is marked estimated.",
      whyItMatters:
        'Stealth work costs more than the list hourly rate suggests: proxies bill by the gigabyte and CAPTCHA solves bill per solve, both on top of session time. This chart shows how to budget a protected-site workload, instead of from the per-hour list price.',
      notes: [note],
      format: (v: number) => fmtUsd(v, 2),
      unit: 'USD / 1k sessions',
      chips: costChips(true),
      compare: true,
      antibot: filters.antibot,
    },
  ];

  return (
    <div className="space-y-6">
      {configs.map((config) => {
        const sel = selectChart(
          summary,
          config.targetSet,
          filters.concurrency,
          config.antibot,
          filters.comparableOnly,
          config.metric,
        );
        // Per-1,000 projections mark providers with a pricing caveat for this target set with *, and a footnote
        // under the chart, as the spend projector does.
        const projectionNote = (provider: string) =>
          config.id === 'atScale' ? undefined : summary.pricing?.projectionNotes?.[provider]?.[config.targetSet];
        const data = sel.data.map((d) => ({
          ...d,
          marked: projectionNote(d.provider) != null,
          markNote: projectionNote(d.provider),
        }));
        // Only providers with a bar: rows without a value aren't drawn, so their note would explain nothing.
        const footnotes = data.flatMap((d) => (d.value != null ? (projectionNote(d.provider) ?? []) : []));
        return (
          <MetricCard
            key={config.id}
            id={`cost-${config.id}`}
            title={config.title}
            descriptor={`${config.descriptor} · ${scopeSuffix(config.targetSet, config.antibot, summary)}`}
            coverage={sel.coverage}
            coverageDetail={
              sel.coverageDetail ? `${sel.coverageDetail} · providers without pricing data show no bar` : undefined
            }
            chips={config.chips}
            definitionTitle={config.definitionTitle}
            definition={config.definition}
            whyItMatters={config.whyItMatters}
            moreNotes={config.notes}
          >
            <RankBarChart
              data={data}
              excluded={sel.excluded}
              notBenchmarked={sel.notBenchmarked}
              format={config.format}
              unit={config.unit}
              direction="lower"
              compare={config.compare ? sel.compare : false}
              footnotes={footnotes}
              ariaLabel={`${config.title}.${coverageSentence(sel.coverage)}`}
            />
          </MetricCard>
        );
      })}
      <MetricCard
        id="cost-projector"
        title="Monthly spend projector"
        descriptor="Cheapest plan for your sessions and concurrency · Ranked by projected monthly total, with the arithmetic shown"
        coverage={
          pricingCount < summary.providers.length
            ? `${pricingCount} of ${summary.providers.length} providers have pricing data`
            : undefined
        }
        coverageDetail={
          pricingCount < summary.providers.length
            ? 'Providers without a pricing model in the benchmark code show “Not measured”.'
            : undefined
        }
        definitionTitle="How the projection works"
        definition="Projected monthly spend = plan fee + overage, using each provider's cheapest published plan for your concurrency and volume. Usage is monthly sessions × the cost per session, with browser time priced for at least 60 seconds (benchmark sessions are one page load, about 2-8 s) and proxy/CAPTCHA add-ons as measured in this run; the fee already pays for the plan's included usage, so only usage beyond it is added, at the plan's overage rate. Browserless is priced on annual billing (the only provider that offers it), and Browser Use's concurrency prepayment counts spread over 12 months. The per-session figure is duration-dependent (it reflects how long each provider actually took on these targets). On protected targets, it folds in the stealth add-ons the benchmark code measured in this run, where available."
        whyItMatters="Monthly spend is the number your finance team cares about. Set your real session volume to see how per-session differences that look like rounding errors can compound into meaningful budget lines at scale."
        moreNotes={[note]}
      >
        <CostProjector summary={summary} targetSet="baseline" />
      </MetricCard>
    </div>
  );
}
