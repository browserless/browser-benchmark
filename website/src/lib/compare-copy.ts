import type { Summary } from './aggregate';
import { pairTitle } from './compare';
import type { PairPlanSummary } from './compare-markdown';
import { featureCell, featureStatusLabel, type FeatureStatus, type FeaturesFile } from './features';
import { fmtDate, providerName } from './format';
import { providerMetrics, type ProviderMetric, type ProviderMetricId } from './provider-profile';

export const COMPARE_INDEX_TITLE = 'Compare Cloud Browser Providers | Cloud Browser Benchmark';

export const COMPARE_INDEX_DESCRIPTION =
  'Head-to-head comparisons of cloud browser providers on protected-site bypass, speed, reliability and price, plus a feature matrix across every provider.';

/** Document title for a pair page. Short enough that the brand is not cut off. */
export function pairPageTitle(a: string, b: string): string {
  return `${pairTitle(a, b)} | Cloud Browser Benchmark`;
}

const DESCRIPTION_FIGURES: { id: ProviderMetricId; label: string }[] = [
  { id: 'bypass', label: 'bypass' },
  { id: 'speed', label: 'round trip' },
  { id: 'failure', label: 'failure rate' },
  { id: 'price', label: 'price' },
];

/**
 * Meta description for a pair page. One measured figure keeps each snippet distinct.
 * Both values are stated; the sentence does not pick a winner.
 */
export function pairPageDescription(summary: Summary | null, a: string, b: string): string {
  const lead = `${providerName(a)} vs ${providerName(b)}`;
  const runDate = summary ? fmtDate(summary.meta.timestamp) : null;
  const metrics = summary ? pairMetrics(summary, a, b) : [];
  for (const figure of DESCRIPTION_FIGURES) {
    const metric = metrics.find((candidate) => candidate.id === figure.id);
    if (!metric || metric.a.value == null || metric.b.value == null || !runDate) continue;
    return `${lead}: ${figure.label} ${metric.a.formatted} vs ${metric.b.formatted} (${runDate}). Open benchmark with features and plans.`;
  }
  return runDate
    ? `${lead}: open benchmark of bypass, speed, reliability, price, features, and plans (${runDate}).`
    : `${lead}: open benchmark of bypass, speed, reliability, price, features, and plans.`;
}

/**
 * Copy for the /compare/<a>-vs-<b>/ pages, generated from published results and features.json.
 * Never declares an overall winner: each metric says which side measured better and by how much, and the
 * "which to pick" text ties each provider to the metrics it measured better on.
 */

export interface PairMetric {
  id: ProviderMetricId;
  label: string;
  a: ProviderMetric;
  b: ProviderMetric;
  /** Which side measured better; null when either is unmeasured or they are equal. */
  better: 'a' | 'b' | null;
}

export function pairMetrics(summary: Summary, a: string, b: string): PairMetric[] {
  const metricsA = providerMetrics(summary, a);
  const metricsB = providerMetrics(summary, b);
  return metricsA.map((metricA) => {
    const metricB = metricsB.find((candidate) => candidate.id === metricA.id)!;
    let better: 'a' | 'b' | null = null;
    if (metricA.value != null && metricB.value != null && metricA.value !== metricB.value) {
      const aHigher = metricA.value > metricB.value;
      better = metricA.direction === 'higher' ? (aHigher ? 'a' : 'b') : aHigher ? 'b' : 'a';
    }
    return { id: metricA.id, label: metricA.label, a: metricA, b: metricB, better };
  });
}

const PICK_PHRASE: Record<ProviderMetricId, string> = {
  bypass: 'getting through antibot-protected sites',
  speed: 'speed',
  failure: 'fewer infrastructure failures',
  price: 'list price',
};

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** One sentence per provider that measured better on at least one metric. */
export function pickGuidance(metrics: PairMetric[], a: string, b: string): string[] {
  const lines: string[] = [];
  for (const [side, provider] of [
    ['a', a],
    ['b', b],
  ] as const) {
    const wins = metrics.filter((metric) => metric.better === side).map((metric) => PICK_PHRASE[metric.id]);
    const verb = wins.length === 1 ? 'matters' : 'matter';
    if (wins.length > 0) lines.push(`Pick ${providerName(provider)} if ${joinWords(wins)} ${verb} most.`);
  }
  return lines;
}

function metricAnswer(metric: PairMetric, a: string, b: string, runDate: string, what: string): string {
  const nameA = providerName(a);
  const nameB = providerName(b);
  if (metric.a.value == null || metric.b.value == null) {
    const missing = metric.a.value == null ? nameA : nameB;
    return `${missing} has no measured ${what} in the run from ${runDate}, so the two can't be compared on it yet.`;
  }
  const values = `${nameA} measured ${metric.a.formatted} and ${nameB} measured ${metric.b.formatted}`;
  if (metric.better == null) return `In the run from ${runDate}, ${values}, the same result.`;
  const better = metric.better === 'a' ? nameA : nameB;
  return `In the run from ${runDate}, ${values}, so ${better} measured better on ${what}.`;
}

export interface PairFaqItem {
  question: string;
  answer: string;
}

export function pairFaq(summary: Summary | null, features: FeaturesFile, a: string, b: string): PairFaqItem[] {
  const nameA = providerName(a);
  const nameB = providerName(b);
  const items: PairFaqItem[] = [];
  if (summary) {
    const runDate = fmtDate(summary.meta.timestamp);
    const byId = Object.fromEntries(pairMetrics(summary, a, b).map((metric) => [metric.id, metric])) as Record<
      ProviderMetricId,
      PairMetric
    >;
    items.push(
      {
        question: `Which gets through protected sites more often, ${nameA} or ${nameB}?`,
        answer: metricAnswer(byId.bypass, a, b, runDate, 'protected-site bypass'),
      },
      {
        question: `Is ${nameA} faster than ${nameB}?`,
        answer: metricAnswer(byId.speed, a, b, runDate, 'median full round trip'),
      },
      {
        question: `Which is more reliable, ${nameA} or ${nameB}?`,
        answer: metricAnswer(byId.failure, a, b, runDate, 'infrastructure failure rate'),
      },
      {
        question: `Which is cheaper, ${nameA} or ${nameB}?`,
        answer: metricAnswer(byId.price, a, b, runDate, 'published browser price'),
      },
    );
  }
  const captchaA = featureCell(features, a, 'captcha_solving').status;
  const captchaB = featureCell(features, b, 'captcha_solving').status;
  const captchaText = (name: string, status: FeatureStatus) =>
    status === 'unknown'
      ? `${name}'s CAPTCHA solving is not confirmed yet`
      : `${name}: ${featureStatusLabel(status).toLowerCase()}`;
  items.push({
    question: `Do ${nameA} and ${nameB} solve CAPTCHAs?`,
    answer: `${captchaText(nameA, captchaA)}. ${captchaText(nameB, captchaB)}. The features table on this page links each answer to its source.`,
  });
  return items;
}

const TLDR_PHRASE: Record<ProviderMetricId, string> = {
  bypass: 'protected-site bypass',
  speed: 'speed',
  failure: 'reliability',
  price: 'list price',
};

/** How many feature names a TL;DR line spells out before it says "and N more". */
const TLDR_FEATURE_NAMES = 4;

export interface PairTldrItem {
  label: string;
  text: string;
}

function namedList(names: string[]): string {
  if (names.length <= TLDR_FEATURE_NAMES) return joinWords(names);
  return `${names.slice(0, TLDR_FEATURE_NAMES).join(', ')} and ${names.length - TLDR_FEATURE_NAMES} more`;
}

function planSentence(name: string, plan: PairPlanSummary): string {
  if (plan.free === '--' && plan.entry === '--') return `${name} has no plans in the pricing snapshot yet.`;
  const free = plan.free.startsWith('Yes') ? 'has a free tier' : 'has no free tier';
  return plan.entry === '--' ? `${name} ${free}.` : `${name} ${free}; paid plans start at ${plan.entry}.`;
}

/**
 * The short summary at the top of a pair page: what the newest shared run measured, where the confirmed features
 * differ, and how the plans start. Like the rest of the page copy it states each side and never names an overall
 * winner. A feature counts as a difference only when one provider offers it (Yes or Limited) and the other's own
 * docs say No; Unknown entries are counted separately, never treated as a No.
 */
export function pairTldr({
  summary,
  metrics,
  features,
  a,
  b,
  planA,
  planB,
}: {
  summary: Summary | null;
  metrics: PairMetric[];
  features: FeaturesFile;
  a: string;
  b: string;
  planA: PairPlanSummary;
  planB: PairPlanSummary;
}): PairTldrItem[] {
  const nameA = providerName(a);
  const nameB = providerName(b);
  const items: PairTldrItem[] = [];

  if (summary) {
    const clauses = (['a', 'b'] as const).flatMap((side) => {
      const wins = metrics.filter((metric) => metric.better === side).map((metric) => TLDR_PHRASE[metric.id]);
      return wins.length ? [`${side === 'a' ? nameA : nameB} measured better on ${joinWords(wins)}`] : [];
    });
    const open = metrics.filter((metric) => metric.better == null).map((metric) => TLDR_PHRASE[metric.id]);
    const level = open.length ? ` They are level or not both measured on ${joinWords(open)}.` : '';
    items.push({
      label: 'Benchmark',
      text: clauses.length
        ? `In the run from ${fmtDate(summary.meta.timestamp)}, ${clauses.join('; ')}.${level}`
        : `In the run from ${fmtDate(summary.meta.timestamp)}, neither measured better on a headline metric.${level}`,
    });
  } else {
    items.push({ label: 'Benchmark', text: `No published run has measured ${nameA} and ${nameB} together yet.` });
  }

  const rows = features.areas.flatMap((area) =>
    area.features.flatMap((feature) =>
      feature.children?.length
        ? feature.children.map((child) => ({ id: child.id, label: `${feature.label} (${child.label})` }))
        : [{ id: feature.id, label: feature.label }],
    ),
  );
  const offers = (status: FeatureStatus) => status === 'yes' || status === 'limited';
  const onlyA: string[] = [];
  const onlyB: string[] = [];
  let both = 0;
  let unknown = 0;
  for (const row of rows) {
    const statusA = featureCell(features, a, row.id).status;
    const statusB = featureCell(features, b, row.id).status;
    if (statusA === 'unknown' || statusB === 'unknown') unknown += 1;
    else if (offers(statusA) && offers(statusB)) both += 1;
    else if (offers(statusA) && statusB === 'no') onlyA.push(row.label);
    else if (offers(statusB) && statusA === 'no') onlyB.push(row.label);
  }
  const featureParts = [`Both offer ${both} of the ${rows.length} features listed.`];
  if (onlyA.length) featureParts.push(`Only ${nameA} offers ${namedList(onlyA)}.`);
  if (onlyB.length) featureParts.push(`Only ${nameB} offers ${namedList(onlyB)}.`);
  if (!onlyA.length && !onlyB.length) featureParts.push('Neither offers a confirmed feature the other lacks.');
  if (unknown) {
    featureParts.push(`${unknown} ${unknown === 1 ? 'is' : 'are'} not confirmed yet for one or both.`);
  }
  items.push({ label: 'Features', text: featureParts.join(' ') });

  items.push({ label: 'Plans', text: `${planSentence(nameA, planA)} ${planSentence(nameB, planB)}` });
  return items;
}
