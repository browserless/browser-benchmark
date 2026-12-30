import type { Cell, Summary, TargetSet, Concurrency } from './aggregate';
import { findCell, hasFullStealthCoverage } from './aggregate';
import { COST_MIN_SESSION_S } from '@/config';
import { fmtDurationMs, fmtMs, fmtPct, fmtUsd, fmtUsdPerHour, formatRunnerRegion, providerName } from './format';

/**
 * Generated prose: leader summaries (4.14) and FAQ answers (4.15).
 *
 * These are computed from the aggregation layer, never hand-written; the
 * sentences must change when the data changes. If a metric's leaders are all
 * provisional, the line says so instead of naming them.
 */

interface Ranked {
  provider: string;
  value: number;
  provisional: boolean;
}

function rank(
  cells: Cell[],
  providers: string[],
  targetSet: TargetSet,
  concurrency: Concurrency,
  antibot: string | null,
  pick: (c: Cell) => number | null,
  direction: 'high' | 'low',
  extraProvisional: (c: Cell) => boolean = (c) => c.sampleProvisional,
): Ranked[] {
  const entries: Ranked[] = [];
  for (const p of providers) {
    const cell = findCell(cells, p, targetSet, concurrency, antibot);
    if (!cell || cell.status !== 'benchmarked') continue;
    const value = pick(cell);
    if (value == null) continue;
    entries.push({ provider: p, value, provisional: extraProvisional(cell) || cell.thinTargets });
  }
  return entries.sort((a, b) => (direction === 'high' ? b.value - a.value : a.value - b.value));
}

function leaderLine(metricLabel: string, ranked: Ranked[], format: (v: number) => string, qualifier: string): string {
  const solid = ranked.filter((r) => !r.provisional);
  if (ranked.length === 0) return `${metricLabel}: no measured data under the current filters.`;
  if (solid.length === 0) {
    return `${metricLabel}: all measured figures are provisional (single samples or thin target coverage); no leaders named.`;
  }
  const top = solid.slice(0, 3);
  const names = top.map((r) => `${providerName(r.provider)} (${format(r.value)})`);
  const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')}, then ${names.at(-1)}`;
  const excluded = ranked.length - solid.length;
  const suffix = excluded > 0 ? ` ${excluded} provisional figure${excluded === 1 ? '' : 's'} excluded.` : '';
  return `${metricLabel} (${qualifier}): ${listed}.${suffix}`;
}

export interface LeaderContext {
  targetSet: TargetSet;
  concurrency: Concurrency;
  antibot: string | null;
  comparableOnly: boolean;
}

export function leaderSummaries(summary: Summary, ctx: LeaderContext): string[] {
  const { cells, providers } = summary;
  const { targetSet, concurrency, antibot } = ctx;
  const scope = `${targetSet} targets, concurrency ${concurrency}`;

  const bypass = rank(cells, providers, targetSet, concurrency, antibot, (c) => c.bypassRate.value, 'high');
  const frt = rank(cells, providers, targetSet, concurrency, antibot, (c) => c.fullRoundTripMs.value, 'low');
  const navigation = rank(cells, providers, targetSet, concurrency, antibot, (c) => c.navigationMs.value, 'low');
  const consistency = rank(cells, providers, targetSet, concurrency, antibot, (c) => c.consistencyMs.value, 'low');
  const cost = rank(cells, providers, targetSet, concurrency, antibot, (c) => c.costAt10MinUsd, 'low');

  const lines = [
    leaderLine('Highest bypass rate', bypass, (v) => fmtPct(v), scope),
    leaderLine('Fastest full round trip', frt, (v) => `${fmtMs(v)} ms median`, scope),
    leaderLine('Fastest in-session navigation', navigation, (v) => `${fmtMs(v)} ms median`, scope),
    leaderLine('Most consistent round trip', consistency, (v) => `σ ${fmtMs(v)} ms`, scope),
    leaderLine(
      'Lowest list price per standard browser hour',
      cost,
      (v) => fmtUsdPerHour(v),
      'plain sessions, stealth add-ons excluded',
    ),
  ];
  return lines;
}

export interface FaqItem {
  question: string;
  answer: string;
}

function joinAnd(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`;
}

function topList(solid: Ranked[], format: (v: number) => string): string {
  const names = solid.slice(0, 3).map((r) => `${providerName(r.provider)} (${format(r.value)})`);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')}, then ${names.at(-1)}`;
}

function rankedAnswer(intro: string, ranked: Ranked[], format: (v: number) => string, outro: string): string {
  const solid = ranked.filter((r) => !r.provisional);
  if (ranked.length === 0) return `${intro} no provider has a measured value in this run. ${outro}`;
  if (solid.length === 0) {
    return `${intro} every measured figure is provisional (single samples or thin target coverage), so no leaders are named. ${outro}`;
  }
  return `${intro} ${topList(solid, format)}. ${outro}`;
}

function headlineFaq(summary: Summary): FaqItem[] {
  const { cells, providers } = summary;
  const month = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(summary.meta.timestamp),
  );
  const run = `In the ${month} run from ${formatRunnerRegion(summary.meta.region)}`;
  // Protected-target rows can come from another region's run in the same release.
  const protectedOrigin = summary.protectedMeasuredFrom ? formatRunnerRegion(summary.protectedMeasuredFrom) : null;
  const protectedRun = protectedOrigin
    ? `In the ${month} run, with protected targets measured from ${protectedOrigin}`
    : run;

  const speed = rank(cells, providers, 'baseline', 1, null, (c) => c.fullRoundTripMs.value, 'low');
  const navigation = rank(cells, providers, 'baseline', 1, null, (c) => c.navigationMs.value, 'low');
  const cost = rank(cells, providers, 'baseline', 1, null, (c) => c.costPer1000Usd.value, 'low');
  const hasStealth = hasFullStealthCoverage(summary);
  const bypass = hasStealth ? rank(cells, providers, 'protected', 1, null, (c) => c.bypassRate.value, 'high') : [];

  const msFmt = (v: number) => fmtDurationMs(v);
  const usdFmt = (v: number) => fmtUsd(v, 2);
  // Every provider tied for the best non-provisional figure, joined into one name.
  const leader = (ranked: Ranked[]) => {
    const solid = ranked.filter((r) => !r.provisional);
    if (solid.length === 0) return null;
    return joinAnd(solid.filter((r) => r.value === solid[0].value).map((r) => providerName(r.provider)));
  };

  const faq: FaqItem[] = [
    {
      question: 'What is the fastest cloud browser for web automation?',
      answer: [
        rankedAnswer(
          `${run}, the fastest providers by median full round trip (request a session, load the page, verify its content) on open targets, one session at a time, were`,
          speed,
          msFmt,
          'Full round trip includes session startup and teardown.',
        ),
        rankedAnswer(
          'By median in-session navigation (page load after a session is ready) on the same targets, the fastest were',
          navigation,
          msFmt,
          'Latency depends on where you measure from, so these figures apply to this region.',
        ),
      ].join(' '),
    },
    {
      question: 'Which cloud browser is most reliable on protected sites?',
      answer: hasStealth
        ? rankedAnswer(
            `${protectedRun}, the highest mean bypass rates against antibot-protected targets, one session at a time, were`,
            bypass,
            (v) => fmtPct(v),
            'Results vary by antibot vendor; the antibot matrix breaks them down per vendor.',
          )
        : `This regional run does not include full-stealth measurements on protected targets. Select a full-coverage run to compare bypass rates.`,
    },
    {
      question: 'What is the cheapest cloud browser per 1,000 sessions?',
      answer: rankedAnswer(
        `${run}, the lowest projected costs per 1,000 sessions on open targets were`,
        cost,
        usdFmt,
        `Each session is priced for at least ${COST_MIN_SESSION_S} seconds at the provider's published rate, rounded the way it bills; plan fees and stealth add-ons are excluded.`,
      ),
    },
  ];

  const metrics = [
    { ranked: speed, lead: 'was fastest' },
    ...(hasStealth ? [{ ranked: bypass, lead: 'had the highest bypass rate on protected sites' }] : []),
    { ranked: cost, lead: 'was cheapest per 1,000 sessions' },
  ];
  const leadsByProvider = new Map<string, string[]>();
  for (const m of metrics) {
    const top = leader(m.ranked);
    if (top) leadsByProvider.set(top, [...(leadsByProvider.get(top) ?? []), m.lead]);
  }
  // Tied leaders share a plural verb ("Alpha and Beta were cheapest").
  const leads = [...leadsByProvider].map(([name, phrases]) => {
    const text = `${name} ${joinAnd(phrases)}`;
    return name.includes(' and ') ? text.replace(/ was /, ' were ') : text;
  });
  const originNote = hasStealth && protectedOrigin ? ` (protected-site results measured from ${protectedOrigin})` : '';
  faq.push({
    question: 'What is the best cloud browser for AI agents?',
    answer: [
      'It depends on what your agents spend their time on: speed, getting past antibot protection, or cost at volume.',
      leads.length > 0 ? `${run}, ${leads.join('; ')}${originNote}.` : null,
      'Agent fleets run many sessions at once, so also check how much each provider degrades at five concurrent sessions.',
    ]
      .filter(Boolean)
      .join(' '),
  });

  return faq;
}

export function generateFaq(summary: Summary): FaqItem[] {
  const { cells, providers } = summary;

  const notBenchmarked = providers.filter((p) =>
    (['baseline', 'protected'] as const).some((ts) => findCell(cells, p, ts, 1, null)?.status === 'not_benchmarked'),
  );
  const benchmarkedCount = providers.length - notBenchmarked.length;

  const faq: FaqItem[] = headlineFaq(summary);

  faq.push({
    question: 'How many automated browser providers were actually benchmarked?',
    answer:
      notBenchmarked.length > 0
        ? `${benchmarkedCount} of ${providers.length} providers produced usable results everywhere. ${notBenchmarked
            .map(providerName)
            .join(
              ', ',
            )} failed to run on at least one target set for configuration, billing, or authentication reasons; those results are marked “not benchmarked”, never scored as 0%.`
        : `All ${providers.length} providers produced usable results on both target sets.`,
  });

  faq.push({
    question: 'What is the difference between blocked, failed, and not benchmarked?',
    answer:
      'Blocked means the antibot defeated the session, which is a genuine stealth result that counts toward bypass rate. Failed means an infrastructure error (e.g., timeout, 5xx, or dropped connection) that counts toward the failure metric and also produces a bypass rate of zero; that zero does not mean the antibot blocked the session. Not benchmarked means that the provider never really ran due to an account, billing, or configuration error, so it is excluded from scoring entirely and shown as †, never as 0%. Missing measurements are shown as --. The three outcomes are always kept separate.',
  });

  faq.push({
    question: 'Are proxy and CAPTCHA (stealth) costs included in the cost figures?',
    answer:
      summary.proxyGbMeasured || summary.captchaSolvesMeasured
        ? `Partly, and only where the benchmark code measured them this run: ${[
            summary.proxyGbMeasured ? 'residential proxy bandwidth' : null,
            summary.captchaSolvesMeasured ? 'CAPTCHA solving' : null,
          ]
            .filter(Boolean)
            .join(
              ' and ',
            )} are folded into the projected per-1,000-session cost on protected targets. Two structural gaps: a provider whose proxy bandwidth can't be measured or priced (Browserless's BrowserQL path has no CDP session to measure it from) has no protected-target cost at all, rather than session time presented as a total; and CAPTCHA solve counts are only observable on providers with an API that reports them. List price per browser hour is a base rate that never includes either.`
        : 'Not yet. Cost figures currently price the standard browser session only; proxy bandwidth and CAPTCHA solve fees are metered add-ons the benchmark code does not capture in this run, so they are excluded from every cost figure.',
  });

  faq.push({
    question: 'Why is everything measured from one region?',
    answer: `Latency here is a client-to-provider round trip, so where it was measured from is part of the result. This run measured which browser automation platform has the lowest latency from ${formatRunnerRegion(summary.meta.region)}, so figures from a different origin are not comparable. The region is declared in the run metadata, rather than being guessed from geo-IP.`,
  });

  faq.push({
    question: 'How do I reproduce a result?',
    answer:
      "Clone the benchmark repository, check out the gitSha recorded in the results file linked from Run history below, add your provider API keys to .env, set BENCHMARK_REGION to that run's region, and run the Track 1 entry point on the Node version it recorded. The full commands and the repository link are in the Methodology section on the About page. Your latency will differ if you measure from another region.",
  });

  return faq;
}
