import { providerName } from './format';
import type { RunFile } from '../../../shared/results-schema';

/**
 * Provider pairs for the /compare/ pages. Pure: safe to import into client code.
 *
 * Every pair of providers gets a page at /compare/<a>-vs-<b>/. A pair's canonical order is the order people
 * search it in, where the first-wave list below gives one, and alphabetical by slug otherwise; the reverse
 * order redirects to it. Only first-wave pairs are indexed and listed in the sitemap.
 */

/** Pairs to index first, in priority order, each in its canonical (searched) order. */
export const FIRST_WAVE_PAIRS: readonly (readonly [string, string])[] = [
  ['browserbase', 'browserusecloud'],
  ['browserbase', 'browserless'],
  ['browserbase', 'kernel'],
  ['browserbase', 'hyperbrowser'],
  ['kernel', 'browserusecloud'],
  ['steel', 'browserbase'],
  ['browserless', 'browserusecloud'],
  ['anchorbrowser', 'hyperbrowser'],
  ['driver', 'kernel'],
  ['browserless', 'hyperbrowser'],
  ['browserless', 'driver'],
  ['browserless', 'steel'],
  ['anchorbrowser', 'browserless'],
  ['browserless', 'kernel'],
];

/**
 * Display order of the Popular comparisons list on /compare/. Indexed pairs listed here come first, in this
 * order; the rest follow in first-wave order. Does not change which pairs are indexed or their canonical order.
 */
export const POPULAR_ORDER: readonly (readonly [string, string])[] = [
  ['browserbase', 'browserless'],
  ['browserless', 'hyperbrowser'],
  ['browserless', 'driver'],
  ['browserless', 'steel'],
  ['anchorbrowser', 'browserless'],
  ['browserless', 'kernel'],
  ['browserless', 'browserusecloud'],
];

/** How many pairs the Popular comparisons grid on /compare/ shows. */
export const POPULAR_LIMIT = 9;

function samePair(x: readonly [string, string], a: string, b: string): boolean {
  return (x[0] === a && x[1] === b) || (x[0] === b && x[1] === a);
}

function popularRank([a, b]: Pair): number {
  const index = POPULAR_ORDER.findIndex((x) => samePair(x, a, b));
  return index === -1 ? POPULAR_ORDER.length + firstWaveIndex(a, b) : index;
}

/** The first POPULAR_LIMIT indexed pairs among `pairs`, in Popular comparisons order. */
export function popularPairs(pairs: readonly Pair[]): Pair[] {
  return pairs
    .filter(([a, b]) => isIndexedPair(a, b))
    .sort((x, y) => popularRank(x) - popularRank(y))
    .slice(0, POPULAR_LIMIT);
}

/**
 * Pairs not shown in the Popular comparisons grid. Indexed overflow stays first, in the same display order,
 * then every other pair in the input order.
 */
export function otherComparisonPairs(pairs: readonly Pair[]): Pair[] {
  const shown = new Set(popularPairs(pairs).map(([a, b]) => pairSlug(a, b)));
  const rest = pairs.filter(([a, b]) => !shown.has(pairSlug(a, b)));
  return [
    ...rest.filter(([a, b]) => isIndexedPair(a, b)).sort((x, y) => popularRank(x) - popularRank(y)),
    ...rest.filter(([a, b]) => !isIndexedPair(a, b)),
  ];
}

const SEPARATOR = '-vs-';

export type Pair = [string, string];

export function pairSlug(a: string, b: string): string {
  return `${a}${SEPARATOR}${b}`;
}

/** Splits a pair slug; null when it is not two different providers. */
export function parsePairSlug(value: string): Pair | null {
  const parts = value.split(SEPARATOR);
  if (parts.length !== 2) return null;
  const [a, b] = parts;
  if (!a || !b || a === b) return null;
  return [a, b];
}

function firstWaveIndex(a: string, b: string): number {
  return FIRST_WAVE_PAIRS.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export function isIndexedPair(a: string, b: string): boolean {
  return firstWaveIndex(a, b) !== -1;
}

/** First indexed pair whose providers are both present. Homepage head-to-head default. */
export function defaultIndexedPair(providers: readonly string[]): Pair | null {
  const present = new Set(providers);
  const pair = FIRST_WAVE_PAIRS.find(([a, b]) => present.has(a) && present.has(b));
  return pair ? [pair[0], pair[1]] : null;
}

export function canonicalPair(a: string, b: string): Pair {
  const index = firstWaveIndex(a, b);
  if (index !== -1) return [FIRST_WAVE_PAIRS[index][0], FIRST_WAVE_PAIRS[index][1]];
  return a.localeCompare(b) <= 0 ? [a, b] : [b, a];
}

/** Link to a pair's page, in canonical order, with an optional `#section`. */
export function compareHref(a: string, b: string, hash = ''): string {
  const [x, y] = canonicalPair(a, b);
  return `/compare/${pairSlug(x, y)}/${hash}`;
}

export function pairTitle(a: string, b: string): string {
  return `${providerName(a)} vs ${providerName(b)}`;
}

/** Every pair of the given providers, canonical order: first-wave pairs first, in priority order, then the rest. */
export function allPairs(providers: string[]): Pair[] {
  const present = new Set(providers);
  const sorted = [...present].sort();
  const pairs: Pair[] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) pairs.push(canonicalPair(sorted[i], sorted[j]));
  }
  return pairs.sort((p, q) => {
    const ip = firstWaveIndex(p[0], p[1]);
    const iq = firstWaveIndex(q[0], q[1]);
    if (ip !== -1 || iq !== -1) return (ip === -1 ? Infinity : ip) - (iq === -1 ? Infinity : iq);
    return pairSlug(p[0], p[1]).localeCompare(pairSlug(q[0], q[1]));
  });
}

/** Other pairs that share a provider with this one: first-wave pairs first, then the rest. */
export function relatedPairs(a: string, b: string, providers: string[], limit = 4): Pair[] {
  const [x, y] = canonicalPair(a, b);
  return allPairs(providers)
    .filter(([p, q]) => !(p === x && q === y) && (p === a || p === b || q === a || q === b))
    .slice(0, limit);
}

/** The reverse-order URL of every pair, pointing at its canonical page. */
export function pairRedirects(providers: string[]): { from: string; to: string }[] {
  return allPairs(providers).map(([a, b]) => ({
    from: `/compare/${pairSlug(b, a)}/`,
    to: `/compare/${pairSlug(a, b)}/`,
  }));
}

/**
 * Runs a pair page may show: published runs containing both providers, preferring runs with protected targets,
 * restricted to one runner origin (the newest such run's) so latency is never trended across regions.
 * Keeps the input order (newest first). Empty when the two were never measured in the same run.
 */
export function pairRuns(runs: RunFile[], a: string, b: string): RunFile[] {
  const has = (run: RunFile, provider: string) => run.rows.some((row) => row.provider === provider);
  const both = runs.filter((run) => has(run, a) && has(run, b));
  const fullCoverage = both.filter((run) => run.rows.some((row) => row.targetSet === 'protected'));
  const pool = fullCoverage.length ? fullCoverage : both;
  return pool.filter((run) => run.meta.region === pool[0]?.meta.region);
}
