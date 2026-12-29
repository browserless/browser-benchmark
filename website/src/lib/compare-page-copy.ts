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

export interface CopyBlock {
  lead: string;
  bullets: string[];
}

export function copyBlockText(block: CopyBlock): string {
  return [block.lead, ...block.bullets].join(' ');
}

export function copyBlockMarkdown(block: CopyBlock): string {
  if (block.bullets.length === 0) return block.lead;
  return `${block.lead}\n\n${block.bullets.map((bullet) => `- ${bullet}`).join('\n')}`;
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

export function planListCompact(plans: PlanListItem[]): string {
  if (plans.length === 0) return 'No plans in the pricing snapshot';
  return joinWords(plans.map(planLabel));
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

export const MATRIX_GUIDE: CopyBlock = {
  lead: 'The four tables split two variables.',
  bullets: [
    'Baseline versus antibot-protected sites: whether stealth mode and CAPTCHA handling change the result.',
    '1 session versus 5 concurrent sessions: whether load changes failure rate or speed.',
    'Read the protected-site tables for data extraction or AI agent workloads.',
    'Read the baseline tables for testing and internal tools.',
  ],
};

export const RUN_HISTORY_CAPTION =
  'Every published run that measured both providers from the same origin, oldest first. Infrastructure, proxies or CAPTCHA solving can change between runs without a public changelog.';

export function featureSourcingCaption(): string {
  return "From each provider's own docs and pricing pages. Each feature entry links to its source and the date it was checked. Unknown means no statement was found.";
}

export const STEALTH_HEADING = 'What gets a session past bot detection';

function statusWord(cell: FeatureCell): string {
  return cell.status === 'unknown' ? 'Unknown' : featureStatusLabel(cell.status);
}

export function stealthIntro(features: FeaturesFile, a: string, b: string): CopyBlock {
  const nameA = providerName(a);
  const nameB = providerName(b);
  const bullet = (label: string, featureId: string) =>
    `${label}: ${nameA} ${statusWord(featureCell(features, a, featureId))}; ${nameB} ${statusWord(featureCell(features, b, featureId))}.`;
  return {
    lead: 'Stealth mode, proxies and CAPTCHA solving decide whether a session gets past bot detection.',
    bullets: [
      bullet('Stealth mode', 'stealth_mode'),
      bullet('Residential proxies', 'proxy_residential_pool'),
      bullet('Bring-your-own proxy', 'proxy_byop'),
      bullet('CAPTCHA solving', 'captcha_solving'),
    ],
  };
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

function sessionPhrase(one: boolean, five: boolean): string | null {
  if (one && five) return 'at 1 and 5 sessions';
  if (one) return 'at 1 session';
  if (five) return 'at 5 sessions';
  return null;
}

function leadSentence(summary: Summary | null, provider: string, side: 'a' | 'b', a: string, b: string): string {
  const name = providerName(provider);
  if (!summary) return `${name}: no shared published run yet.`;
  const bits: string[] = [];
  const add = (
    label: string,
    targetSet: TargetSet,
    read: (cell: Cell) => number | null,
    direction: 'higher' | 'lower',
  ) => {
    const phrase = sessionPhrase(
      betterSide(summary, a, b, targetSet, 1, read, direction) === side,
      betterSide(summary, a, b, targetSet, 5, read, direction) === side,
    );
    if (phrase) bits.push(`${label} ${phrase}`);
  };
  add('higher protected-site bypass', 'protected', (cell) => cell.bypassRate.value, 'higher');
  add('lower baseline failure rate', 'baseline', (cell) => cell.failureRate.value, 'lower');
  add('lower protected-site failure rate', 'protected', (cell) => cell.failureRate.value, 'lower');
  add('lower baseline round trip', 'baseline', (cell) => cell.fullRoundTripMs.value, 'lower');
  add('lower protected-site round trip', 'protected', (cell) => cell.fullRoundTripMs.value, 'lower');
  const priceA = measured(cellOf(summary, a, 'baseline', 1), (cell) => cell.costAt10MinUsd);
  const priceB = measured(cellOf(summary, b, 'baseline', 1), (cell) => cell.costAt10MinUsd);
  if (priceA != null && priceB != null && priceA !== priceB && (side === 'a' ? priceA < priceB : priceB < priceA)) {
    bits.push(`lower list price (${fmtUsdPerHour(side === 'a' ? priceA : priceB)} / hr)`);
  }
  if (bits.length === 0)
    return `${name}: did not measure better on bypass, failure rate or round trip in any condition.`;
  return `${name}: ${joinWords(bits)}.`;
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
    leads: [leadSentence(summary, a, 'a', a, b), leadSentence(summary, b, 'b', a, b)],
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

function conditionBullet(
  summary: Summary,
  a: string,
  b: string,
  targetSet: TargetSet,
  concurrency: Concurrency,
  label: string,
  read: (cell: Cell) => number | null,
  format: (value: number) => string,
): string {
  const nameA = providerName(a);
  const nameB = providerName(b);
  const valueA = conditionValue(summary, a, targetSet, concurrency, read, format);
  const valueB = conditionValue(summary, b, targetSet, concurrency, read, format);
  return `${label}: ${nameA} ${valueA}, ${nameB} ${valueB}.`;
}

function splitLead(
  summary: Summary,
  a: string,
  b: string,
  conditions: { targetSet: TargetSet; concurrency: Concurrency }[],
  read: (cell: Cell) => number | null,
  direction: 'higher' | 'lower',
  sameWord: string,
  splitWord: string,
): string {
  const sides = conditions.map((condition) =>
    betterSide(summary, a, b, condition.targetSet, condition.concurrency, read, direction),
  );
  const measuredSides = sides.filter((side) => side != null);
  const runDate = fmtDate(summary.meta.timestamp);
  if (measuredSides.length === 0)
    return `In the run from ${runDate}, the two providers are level or not both measured.`;
  if (measuredSides.every((side) => side === measuredSides[0]) && sides.every((side) => side === measuredSides[0])) {
    return `In the run from ${runDate}, ${providerName(measuredSides[0] === 'a' ? a : b)} measured ${sameWord} in every listed condition.`;
  }
  return `In the run from ${runDate}, ${splitWord} depends on the condition.`;
}

export function bypassFaqAnswer(summary: Summary, a: string, b: string): CopyBlock {
  return {
    lead: splitLead(
      summary,
      a,
      b,
      [
        { targetSet: 'protected', concurrency: 1 },
        { targetSet: 'protected', concurrency: 5 },
      ],
      (cell) => cell.bypassRate.value,
      'higher',
      'the higher protected-site bypass rate',
      'which provider gets through antibot-protected sites more often',
    ),
    bullets: [
      conditionBullet(
        summary,
        a,
        b,
        'protected',
        1,
        '1 session',
        (cell) => cell.bypassRate.value,
        (value) => fmtPct(value, 1),
      ),
      conditionBullet(
        summary,
        a,
        b,
        'protected',
        5,
        '5 concurrent sessions',
        (cell) => cell.bypassRate.value,
        (value) => fmtPct(value, 1),
      ),
    ],
  };
}

export function speedFaqAnswer(summary: Summary, a: string, b: string): CopyBlock {
  return {
    lead: splitLead(
      summary,
      a,
      b,
      CONDITIONS,
      (cell) => cell.fullRoundTripMs.value,
      'lower',
      'the lower median full round trip',
      'which provider is faster',
    ),
    bullets: CONDITIONS.map((condition) =>
      conditionBullet(
        summary,
        a,
        b,
        condition.targetSet,
        condition.concurrency,
        condition.label,
        (cell) => cell.fullRoundTripMs.value,
        fmtDurationMs,
      ),
    ),
  };
}

export function reliabilityFaqAnswer(summary: Summary, a: string, b: string): CopyBlock {
  return {
    lead: splitLead(
      summary,
      a,
      b,
      CONDITIONS,
      (cell) => cell.failureRate.value,
      'lower',
      'the lower infrastructure failure rate',
      'which provider is more reliable',
    ),
    bullets: CONDITIONS.map((condition) =>
      conditionBullet(
        summary,
        a,
        b,
        condition.targetSet,
        condition.concurrency,
        condition.label,
        (cell) => cell.failureRate.value,
        (value) => fmtPct(value, 1),
      ),
    ),
  };
}

export function priceFaqAnswer(
  summary: Summary,
  a: string,
  b: string,
  plansA: PlanListItem[],
  plansB: PlanListItem[],
): CopyBlock {
  const nameA = providerName(a);
  const nameB = providerName(b);
  const runDate = fmtDate(summary.meta.timestamp);
  const priceA = measured(cellOf(summary, a, 'baseline', 1), (cell) => cell.costAt10MinUsd);
  const priceB = measured(cellOf(summary, b, 'baseline', 1), (cell) => cell.costAt10MinUsd);
  const lead =
    priceA == null || priceB == null
      ? `${priceA == null ? nameA : nameB} has no measured list price in the run from ${runDate}.`
      : priceA === priceB
        ? `In the run from ${runDate}, ${nameA} and ${nameB} have the same list price, ${fmtUsdPerHour(priceA)} / hr.`
        : `In the run from ${runDate}, ${priceA < priceB ? nameA : nameB} has the lower list price.`;
  return {
    lead,
    bullets: [
      `${nameA}: ${priceA == null ? 'not measured' : `${fmtUsdPerHour(priceA)} / hr`}. Plans: ${planListCompact(plansA)}.`,
      `${nameB}: ${priceB == null ? 'not measured' : `${fmtUsdPerHour(priceB)} / hr`}. Plans: ${planListCompact(plansB)}.`,
      'List price is not the full cost of a workload.',
    ],
  };
}

export function captchaFaqAnswer(features: FeaturesFile, a: string, b: string): CopyBlock {
  const bullet = (provider: string) => {
    const name = providerName(provider);
    return `${name}: CAPTCHA solving ${statusWord(featureCell(features, provider, 'captcha_solving'))}; reCAPTCHA ${statusWord(featureCell(features, provider, 'captcha_recaptcha'))}; hCaptcha ${statusWord(featureCell(features, provider, 'captcha_hcaptcha'))}; Turnstile ${statusWord(featureCell(features, provider, 'captcha_turnstile'))}.`;
  };
  return {
    lead: "CAPTCHA coverage is taken from each provider's documented feature status.",
    bullets: [bullet(a), bullet(b)],
  };
}

export function hasFiveSessionData(summary: Summary, a: string, b: string): boolean {
  return (['baseline', 'protected'] as const).some((targetSet) => {
    const cellA = cellOf(summary, a, targetSet, 5);
    const cellB = cellOf(summary, b, targetSet, 5);
    return cellA?.status === 'benchmarked' && cellB?.status === 'benchmarked';
  });
}

export function scaleFaqAnswer(summary: Summary, a: string, b: string): CopyBlock {
  return {
    lead: `In the run from ${fmtDate(summary.meta.timestamp)}, use the 5 concurrent session results for a workload that runs several browsers at once.`,
    bullets: [
      conditionBullet(
        summary,
        a,
        b,
        'protected',
        5,
        'Protected bypass, 5 sessions',
        (cell) => cell.bypassRate.value,
        (value) => fmtPct(value, 1),
      ),
      conditionBullet(
        summary,
        a,
        b,
        'protected',
        5,
        'Protected failure rate, 5 sessions',
        (cell) => cell.failureRate.value,
        (value) => fmtPct(value, 1),
      ),
      conditionBullet(
        summary,
        a,
        b,
        'baseline',
        5,
        'Baseline failure rate, 5 sessions',
        (cell) => cell.failureRate.value,
        (value) => fmtPct(value, 1),
      ),
    ],
  };
}

export function chooseFaqAnswer(summary: Summary | null, a: string, b: string): CopyBlock {
  const nameA = providerName(a);
  const nameB = providerName(b);
  if (!summary) {
    return {
      lead: `No published run has measured ${nameA} and ${nameB} together yet.`,
      bullets: ['Use the Which should you pick? table for infrastructure, protocol and plans.'],
    };
  }
  return {
    lead: 'Use the Which should you pick? table. The measured results favor each provider in different conditions.',
    bullets: [leadSentence(summary, a, 'a', a, b), leadSentence(summary, b, 'b', a, b)],
  };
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
