import { findCell, type Cell, type Concurrency, type Summary, type TargetSet } from './aggregate';
import { featureCell, featureStatusLabel, providerProducts, type FeatureCell, type FeaturesFile } from './features';
import { fmtDate, fmtDurationMs, fmtPct, fmtUsdPerHour, providerName } from './format';

/**
 * Generated pair-page copy. Every comparative sentence is tied to one condition
 * (baseline or antibot-protected, 1 session or 5 concurrent). Unknown feature
 * entries stay Unknown. No overall winner is named.
 */

export interface PlanListItem {
  name: string;
  monthlyUsd: number | null;
  custom: boolean;
  billedAnnually: boolean;
}

export interface PairPickRow {
  label: string;
  a: string;
  b: string;
}

export interface PairPickSection {
  leads: string[];
  rows: PairPickRow[];
}

const CONDITIONS: { targetSet: TargetSet; concurrency: Concurrency; label: string }[] = [
  { targetSet: 'baseline', concurrency: 1, label: 'baseline sites at 1 session' },
  { targetSet: 'protected', concurrency: 1, label: 'antibot-protected sites at 1 session' },
  { targetSet: 'baseline', concurrency: 5, label: 'baseline sites at 5 concurrent sessions' },
  { targetSet: 'protected', concurrency: 5, label: 'antibot-protected sites at 5 concurrent sessions' },
];

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

function cellOf(summary: Summary, provider: string, targetSet: TargetSet, concurrency: Concurrency): Cell | undefined {
  return findCell(summary.cells, provider, targetSet, concurrency, null);
}

function measured(cell: Cell | undefined, read: (cell: Cell) => number | null): number | null {
  if (!cell || cell.status !== 'benchmarked') return null;
  return read(cell);
}

function featurePhrase(label: string, cell: FeatureCell): string {
  if (cell.status === 'unknown') return `${label}: Unknown.`;
  const detail = cell.detail
    ? ` ${cell.detail
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/([^.!?])$/, '$1.')}`
    : '';
  return `${label}: ${featureStatusLabel(cell.status)}.${detail}`;
}

function planLabel(plan: PlanListItem): string {
  if (plan.monthlyUsd === 0) return plan.name === 'Free' ? plan.name : `${plan.name} (free)`;
  if (plan.custom || plan.monthlyUsd == null) return `${plan.name} (custom price)`;
  return plan.billedAnnually ? `${plan.name} (billed annually)` : plan.name;
}

export function planListSentence(name: string, plans: PlanListItem[]): string {
  if (plans.length === 0) return `${name} has no plans in the pricing snapshot.`;
  return `${name} plans: ${joinWords(plans.map(planLabel))}.`;
}

export function pairIntro(features: FeaturesFile, a: string, b: string): string {
  const nameA = providerName(a);
  const nameB = providerName(b);
  const products = (provider: string, name: string) => {
    const names = providerProducts(features, provider).map((product) => product.name);
    return names.length ? `${name} lists ${joinWords(names)}` : `${name}'s product lineup is not listed yet`;
  };
  return `${nameA} and ${nameB} both sell hosted browser products. ${products(a, nameA)}, and ${products(b, nameB)}. The same test suite runs against both from one origin and measures protected-site bypass rate, median full round trip, infrastructure failure rate and list price per browser hour.`;
}

export const MATRIX_GUIDE_HEADING = 'Baseline vs antibot-protected, 1 session vs 5 concurrent sessions';

export const MATRIX_GUIDE =
  'The four tables split two variables. Baseline sites versus antibot-protected sites show whether stealth mode and CAPTCHA handling change the result. One session versus five concurrent sessions show whether load changes failure rate or speed. Read the protected-site tables for data extraction or AI agent workloads. Read the baseline tables for testing and internal tools.';

export const RUN_HISTORY_CAPTION =
  "This history includes every published run that measured both providers from the same origin, oldest first, so the trend over time stays visible. A provider's browser infrastructure, proxies or CAPTCHA solving can change between runs without a public changelog.";

export function featureSourcingCaption(a: string, b: string, plansA: PlanListItem[], plansB: PlanListItem[]): string {
  return `These tables come from each provider's own docs and pricing pages. Every feature entry links to its source and the date it was checked. Unknown means no statement was found, not that the feature is missing. ${planListSentence(providerName(a), plansA)} ${planListSentence(providerName(b), plansB)}`;
}

export const STEALTH_HEADING = 'What gets a session past bot detection';

export function stealthIntro(features: FeaturesFile, a: string, b: string): string {
  const coverage = (provider: string) => {
    const name = providerName(provider);
    return `${name}: ${featurePhrase('stealth mode', featureCell(features, provider, 'stealth_mode'))} ${featurePhrase('residential proxies', featureCell(features, provider, 'proxy_residential_pool'))} ${featurePhrase('bring-your-own proxy', featureCell(features, provider, 'proxy_byop'))} ${featurePhrase('CAPTCHA solving', featureCell(features, provider, 'captcha_solving'))}`;
  };
  return `Whether a session gets past bot detection depends on stealth mode, proxies and CAPTCHA solving. The rows below record what each provider documents. ${coverage(a)} ${coverage(b)}`;
}

function conditionValue(
  summary: Summary,
  provider: string,
  targetSet: TargetSet,
  concurrency: Concurrency,
  read: (cell: Cell) => number | null,
  format: (value: number) => string,
): string {
  const value = measured(cellOf(summary, provider, targetSet, concurrency), read);
  return value == null ? 'not measured' : format(value);
}

function betterSide(
  summary: Summary,
  a: string,
  b: string,
  targetSet: TargetSet,
  concurrency: Concurrency,
  read: (cell: Cell) => number | null,
  direction: 'higher' | 'lower',
): 'a' | 'b' | null {
  const valueA = measured(cellOf(summary, a, targetSet, concurrency), read);
  const valueB = measured(cellOf(summary, b, targetSet, concurrency), read);
  if (valueA == null || valueB == null || valueA === valueB) return null;
  const aBetter = direction === 'higher' ? valueA > valueB : valueA < valueB;
  return aBetter ? 'a' : 'b';
}

function favoredConditions(summary: Summary, a: string, b: string, side: 'a' | 'b'): string[] {
  const favored: string[] = [];
  for (const condition of CONDITIONS) {
    const bits: string[] = [];
    if (condition.targetSet === 'protected') {
      const bypass = betterSide(
        summary,
        a,
        b,
        condition.targetSet,
        condition.concurrency,
        (cell) => cell.bypassRate.value,
        'higher',
      );
      if (bypass === side) bits.push('bypass rate');
    }
    const failure = betterSide(
      summary,
      a,
      b,
      condition.targetSet,
      condition.concurrency,
      (cell) => cell.failureRate.value,
      'lower',
    );
    if (failure === side) bits.push('failure rate');
    const speed = betterSide(
      summary,
      a,
      b,
      condition.targetSet,
      condition.concurrency,
      (cell) => cell.fullRoundTripMs.value,
      'lower',
    );
    if (speed === side) bits.push('round trip');
    if (bits.length) favored.push(`${condition.label} on ${joinWords(bits)}`);
  }
  return favored;
}

function leadSentence(
  summary: Summary | null,
  provider: string,
  other: string,
  side: 'a' | 'b',
  a: string,
  b: string,
): string {
  const name = providerName(provider);
  const otherName = providerName(other);
  if (!summary)
    return `${name} and ${otherName} have no shared published run yet, so the benchmark does not favor either one.`;
  const favored = favoredConditions(summary, a, b, side);
  const priceA = measured(cellOf(summary, a, 'baseline', 1), (cell) => cell.costAt10MinUsd);
  const priceB = measured(cellOf(summary, b, 'baseline', 1), (cell) => cell.costAt10MinUsd);
  const priceNote =
    priceA != null && priceB != null && priceA !== priceB
      ? (side === 'a' ? priceA < priceB : priceB < priceA)
        ? ` ${name} also has the lower list price (${fmtUsdPerHour(side === 'a' ? priceA : priceB)} / hr versus ${fmtUsdPerHour(side === 'a' ? priceB : priceA)} / hr).`
        : ''
      : '';
  if (favored.length === 0) {
    return `In the run from ${fmtDate(summary.meta.timestamp)}, ${name} did not measure better than ${otherName} on bypass rate, failure rate or round trip in any of the four conditions.${priceNote}`;
  }
  return `In the run from ${fmtDate(summary.meta.timestamp)}, the measured results favor ${name} for ${joinWords(favored)}.${priceNote}`;
}

function infrastructureCell(features: FeaturesFile, provider: string): string {
  return `${featurePhrase('Self-hosting', featureCell(features, provider, 'self_hosting'))} ${featurePhrase('Dedicated infrastructure', featureCell(features, provider, 'dedicated_infra'))}`;
}

function agentsCell(features: FeaturesFile, provider: string): string {
  return [
    featurePhrase('MCP server', featureCell(features, provider, 'mcp_server')),
    featurePhrase('Hosted browser agent', featureCell(features, provider, 'hosted_agent')),
    featurePhrase('Puppeteer', featureCell(features, provider, 'puppeteer')),
    featurePhrase('Playwright', featureCell(features, provider, 'playwright')),
    featurePhrase('Selenium', featureCell(features, provider, 'selenium')),
  ].join(' ');
}

function sessionsCell(features: FeaturesFile, provider: string): string {
  return [
    featurePhrase('Maximum session length', featureCell(features, provider, 'max_session_length')),
    featurePhrase('Concurrent sessions', featureCell(features, provider, 'concurrency')),
    featurePhrase('Request queuing', featureCell(features, provider, 'request_queuing')),
  ].join(' ');
}

function protocolCell(features: FeaturesFile, provider: string): string {
  return [
    featurePhrase('Chrome DevTools Protocol', featureCell(features, provider, 'cdp')),
    featurePhrase('Playwright', featureCell(features, provider, 'playwright')),
    featurePhrase('Selenium', featureCell(features, provider, 'selenium')),
    featurePhrase('REST APIs', featureCell(features, provider, 'rest_apis')),
    featurePhrase('Multi-browser support', featureCell(features, provider, 'multi_browser')),
  ].join(' ');
}

function pricingCell(features: FeaturesFile, provider: string, plans: PlanListItem[]): string {
  return `${planListSentence(providerName(provider), plans)} ${featurePhrase('Open source', featureCell(features, provider, 'open_source'))} ${featurePhrase('Self-hosting', featureCell(features, provider, 'self_hosting'))}`;
}

function bottomLine(summary: Summary | null, a: string, b: string, side: 'a' | 'b'): string {
  const name = providerName(side === 'a' ? a : b);
  if (!summary)
    return `No published run has measured both providers together, so no workload is favored for ${name} yet.`;
  const favored = favoredConditions(summary, a, b, side);
  if (favored.length === 0) {
    return `In the run from ${fmtDate(summary.meta.timestamp)}, the measured bypass, failure and round-trip results do not favor ${name} in any of the four conditions.`;
  }
  return `In the run from ${fmtDate(summary.meta.timestamp)}, the measured results favor ${name} for ${joinWords(favored)}. This is not an overall ranking.`;
}

export function pairPickSection({
  summary,
  features,
  a,
  b,
  plansA,
  plansB,
}: {
  summary: Summary | null;
  features: FeaturesFile;
  a: string;
  b: string;
  plansA: PlanListItem[];
  plansB: PlanListItem[];
}): PairPickSection {
  return {
    leads: [leadSentence(summary, a, b, 'a', a, b), leadSentence(summary, b, a, 'b', a, b)],
    rows: [
      { label: 'Infrastructure', a: infrastructureCell(features, a), b: infrastructureCell(features, b) },
      { label: 'Agents and scripting', a: agentsCell(features, a), b: agentsCell(features, b) },
      { label: 'Sessions', a: sessionsCell(features, a), b: sessionsCell(features, b) },
      { label: 'Protocol', a: protocolCell(features, a), b: protocolCell(features, b) },
      { label: 'Pricing and licensing', a: pricingCell(features, a, plansA), b: pricingCell(features, b, plansB) },
      { label: 'Bottom line', a: bottomLine(summary, a, b, 'a'), b: bottomLine(summary, a, b, 'b') },
    ],
  };
}

function conditionSentence(
  summary: Summary,
  a: string,
  b: string,
  targetSet: TargetSet,
  concurrency: Concurrency,
  label: string,
  read: (cell: Cell) => number | null,
  format: (value: number) => string,
  betterWord: string,
  direction: 'higher' | 'lower',
): string {
  const nameA = providerName(a);
  const nameB = providerName(b);
  const valueA = conditionValue(summary, a, targetSet, concurrency, read, format);
  const valueB = conditionValue(summary, b, targetSet, concurrency, read, format);
  const better = betterSide(summary, a, b, targetSet, concurrency, read, direction);
  const measuredText = `${nameA} measured ${valueA} and ${nameB} measured ${valueB}`;
  if (valueA === 'not measured' || valueB === 'not measured') {
    return `On ${label}, ${measuredText}.`;
  }
  if (better == null) return `On ${label}, ${measuredText}, the same result.`;
  return `On ${label}, ${measuredText}, so ${better === 'a' ? nameA : nameB} measured ${betterWord}.`;
}

export function bypassFaqAnswer(summary: Summary, a: string, b: string): string {
  const runDate = fmtDate(summary.meta.timestamp);
  return [
    `In the run from ${runDate}, protected-site bypass is reported separately for 1 session and for 5 concurrent sessions.`,
    conditionSentence(
      summary,
      a,
      b,
      'protected',
      1,
      'antibot-protected sites at 1 session',
      (cell) => cell.bypassRate.value,
      (value) => fmtPct(value, 1),
      'the higher bypass rate',
      'higher',
    ),
    conditionSentence(
      summary,
      a,
      b,
      'protected',
      5,
      'antibot-protected sites at 5 concurrent sessions',
      (cell) => cell.bypassRate.value,
      (value) => fmtPct(value, 1),
      'the higher bypass rate',
      'higher',
    ),
  ].join(' ');
}

export function speedFaqAnswer(summary: Summary, a: string, b: string): string {
  const runDate = fmtDate(summary.meta.timestamp);
  return [
    `In the run from ${runDate}, median full round trip is reported for each condition.`,
    ...CONDITIONS.map((condition) =>
      conditionSentence(
        summary,
        a,
        b,
        condition.targetSet,
        condition.concurrency,
        condition.label,
        (cell) => cell.fullRoundTripMs.value,
        fmtDurationMs,
        'the lower round trip',
        'lower',
      ),
    ),
  ].join(' ');
}

export function reliabilityFaqAnswer(summary: Summary, a: string, b: string): string {
  const runDate = fmtDate(summary.meta.timestamp);
  return [
    `In the run from ${runDate}, infrastructure failure rate is reported for each condition.`,
    ...CONDITIONS.map((condition) =>
      conditionSentence(
        summary,
        a,
        b,
        condition.targetSet,
        condition.concurrency,
        condition.label,
        (cell) => cell.failureRate.value,
        (value) => fmtPct(value, 1),
        'the lower failure rate',
        'lower',
      ),
    ),
  ].join(' ');
}

export function priceFaqAnswer(
  summary: Summary,
  a: string,
  b: string,
  plansA: PlanListItem[],
  plansB: PlanListItem[],
): string {
  const nameA = providerName(a);
  const nameB = providerName(b);
  const runDate = fmtDate(summary.meta.timestamp);
  const priceA = measured(cellOf(summary, a, 'baseline', 1), (cell) => cell.costAt10MinUsd);
  const priceB = measured(cellOf(summary, b, 'baseline', 1), (cell) => cell.costAt10MinUsd);
  const priceText =
    priceA == null || priceB == null
      ? `${priceA == null ? nameA : nameB} has no measured list price in the run from ${runDate}.`
      : priceA === priceB
        ? `In the run from ${runDate}, ${nameA} and ${nameB} have the same list price, ${fmtUsdPerHour(priceA)} / hr.`
        : `In the run from ${runDate}, ${nameA} lists ${fmtUsdPerHour(priceA)} / hr and ${nameB} lists ${fmtUsdPerHour(priceB)} / hr, so ${priceA < priceB ? nameA : nameB} has the lower list price.`;
  return `${priceText} ${planListSentence(nameA, plansA)} ${planListSentence(nameB, plansB)} List price is not the full cost of a workload. Check each provider's pricing page for the current plan terms.`;
}

export function captchaFaqAnswer(features: FeaturesFile, a: string, b: string): string {
  const coverage = (provider: string) => {
    const name = providerName(provider);
    return `${name}: ${featurePhrase('CAPTCHA solving', featureCell(features, provider, 'captcha_solving'))} ${featurePhrase('reCAPTCHA', featureCell(features, provider, 'captcha_recaptcha'))} ${featurePhrase('hCaptcha', featureCell(features, provider, 'captcha_hcaptcha'))} ${featurePhrase('Cloudflare Turnstile', featureCell(features, provider, 'captcha_turnstile'))}`;
  };
  return `${coverage(a)} ${coverage(b)} The features table on this page links each answer to its source.`;
}

export function hasFiveSessionData(summary: Summary, a: string, b: string): boolean {
  return (['baseline', 'protected'] as const).some((targetSet) => {
    const cellA = cellOf(summary, a, targetSet, 5);
    const cellB = cellOf(summary, b, targetSet, 5);
    return cellA?.status === 'benchmarked' && cellB?.status === 'benchmarked';
  });
}

export function scaleFaqAnswer(summary: Summary, a: string, b: string): string {
  const runDate = fmtDate(summary.meta.timestamp);
  return [
    `In the run from ${runDate}, the 5 concurrent session tables are the comparison for a workload that runs several browsers at once.`,
    conditionSentence(
      summary,
      a,
      b,
      'protected',
      5,
      'antibot-protected sites at 5 concurrent sessions',
      (cell) => cell.bypassRate.value,
      (value) => fmtPct(value, 1),
      'the higher bypass rate',
      'higher',
    ),
    conditionSentence(
      summary,
      a,
      b,
      'protected',
      5,
      'antibot-protected sites at 5 concurrent sessions',
      (cell) => cell.failureRate.value,
      (value) => fmtPct(value, 1),
      'the lower failure rate',
      'lower',
    ),
    conditionSentence(
      summary,
      a,
      b,
      'baseline',
      5,
      'baseline sites at 5 concurrent sessions',
      (cell) => cell.failureRate.value,
      (value) => fmtPct(value, 1),
      'the lower failure rate',
      'lower',
    ),
    'Read those tables rather than the 1 session figures when the workload runs many sessions in parallel.',
  ].join(' ');
}

export function chooseFaqAnswer(summary: Summary | null, a: string, b: string): string {
  const nameA = providerName(a);
  const nameB = providerName(b);
  if (!summary) {
    return `No published run has measured ${nameA} and ${nameB} together yet. Use the Which should you pick? table for the documented infrastructure, protocol and plan differences.`;
  }
  return `Use the Which should you pick? table for infrastructure, agents, sessions, protocol and pricing. ${bottomLine(summary, a, b, 'a')} ${bottomLine(summary, a, b, 'b')}`;
}

export function latestFeatureCheck(features: FeaturesFile): string | null {
  let latest: string | null = null;
  for (const provider of Object.values(features.providers)) {
    for (const entry of Object.values(provider.features)) {
      if (entry.checked && (latest == null || entry.checked > latest)) latest = entry.checked;
    }
  }
  return latest;
}
