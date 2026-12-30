import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allPairs,
  canonicalPair,
  compareHref,
  defaultIndexedPair,
  FIRST_WAVE_PAIRS,
  isIndexedPair,
  otherComparisonPairs,
  POPULAR_LIMIT,
  POPULAR_ORDER,
  popularPairs,
  pairRedirects,
  pairRuns,
  pairSlug,
  parsePairSlug,
  relatedPairs,
} from './compare';
import type { RunFile } from '../../../shared/results-schema';

type Row = RunFile['rows'][number];

function run(fileName: string, region: string, providers: string[], protectedRows = true): RunFile {
  const targetSets = protectedRows ? ['baseline', 'protected'] : ['baseline'];
  const rows = providers.flatMap((provider) => targetSets.map((targetSet) => ({ provider, targetSet })));
  return { fileName, meta: { region } as RunFile['meta'], rows: rows as unknown as Row[] };
}

describe('pair slugs', () => {
  it('round-trips a pair and rejects malformed slugs', () => {
    assert.equal(pairSlug('browserbase', 'kernel'), 'browserbase-vs-kernel');
    assert.deepEqual(parsePairSlug('browserbase-vs-kernel'), ['browserbase', 'kernel']);
    assert.equal(parsePairSlug('browserbase'), null);
    assert.equal(parsePairSlug('kernel-vs-kernel'), null);
    assert.equal(parsePairSlug('a-vs-b-vs-c'), null);
  });

  it('keeps the searched order for first-wave pairs and alphabetical order otherwise', () => {
    assert.deepEqual(canonicalPair('browserusecloud', 'browserbase'), ['browserbase', 'browserusecloud']);
    assert.deepEqual(canonicalPair('browserbase', 'steel'), ['steel', 'browserbase']);
    assert.deepEqual(canonicalPair('notte', 'anchorbrowser'), ['anchorbrowser', 'notte']);
    assert.equal(compareHref('kernel', 'browserbase', '#features'), '/compare/browserbase-vs-kernel/#features');
    assert.equal(isIndexedPair('kernel', 'driver'), true);
    assert.equal(isIndexedPair('notte', 'steel'), false);
  });

  it('defaults the homepage head-to-head to the first indexed pair present', () => {
    assert.deepEqual(defaultIndexedPair(['notte', 'steel', 'browserbase', 'browserusecloud']), [
      'browserbase',
      'browserusecloud',
    ]);
    assert.deepEqual(defaultIndexedPair(['notte', 'kernel', 'driver']), ['driver', 'kernel']);
    assert.equal(defaultIndexedPair(['notte', 'steel']), null);
  });
});

describe('allPairs', () => {
  const providers = [...new Set(FIRST_WAVE_PAIRS.flat()), 'notte'];

  it('lists every pair once, first-wave pairs first in priority order', () => {
    const pairs = allPairs(providers);
    const n = providers.length;
    assert.equal(pairs.length, (n * (n - 1)) / 2);
    assert.equal(new Set(pairs.map(([a, b]) => pairSlug(a, b))).size, pairs.length);
    assert.deepEqual(
      pairs.slice(0, FIRST_WAVE_PAIRS.length),
      FIRST_WAVE_PAIRS.map(([a, b]) => [a, b]),
    );
  });

  it('skips first-wave pairs whose providers are missing', () => {
    assert.deepEqual(allPairs(['kernel', 'driver', 'notte']), [
      ['driver', 'kernel'],
      ['driver', 'notte'],
      ['kernel', 'notte'],
    ]);
  });

  it('redirects each reverse order to its canonical page', () => {
    assert.deepEqual(pairRedirects(['kernel', 'driver']), [
      { from: '/compare/kernel-vs-driver/', to: '/compare/driver-vs-kernel/' },
    ]);
  });

  it('relates only pairs sharing a provider, excluding the pair itself', () => {
    const related = relatedPairs('browserbase', 'kernel', providers, 10);
    assert.ok(related.length > 0);
    for (const [a, b] of related) {
      assert.ok([a, b].some((provider) => provider === 'browserbase' || provider === 'kernel'));
      assert.notDeepEqual([a, b], ['browserbase', 'kernel']);
    }
  });
});

describe('pairRuns', () => {
  it('keeps runs with both providers, prefers protected coverage and one region', () => {
    const runs = [
      run('newest-baseline-only.jsonl', 'us-west', ['alpha', 'beta'], false),
      run('missing-beta.jsonl', 'us-west', ['alpha']),
      run('full.jsonl', 'us-west', ['alpha', 'beta']),
      run('other-region.jsonl', 'eu-west', ['alpha', 'beta']),
      run('older-full.jsonl', 'us-west', ['alpha', 'beta']),
    ];
    assert.deepEqual(
      pairRuns(runs, 'alpha', 'beta').map((entry) => entry.fileName),
      ['full.jsonl', 'older-full.jsonl'],
    );
    assert.deepEqual(pairRuns(runs, 'alpha', 'gamma'), []);
  });
});

describe('popular comparisons order', () => {
  it('shows the first 9 indexed pairs and keeps every other pair in All comparisons', () => {
    const providers = [...new Set(FIRST_WAVE_PAIRS.flat()), 'notte'];
    const pairs = allPairs(providers);
    const popular = popularPairs(pairs);
    const others = otherComparisonPairs(pairs);
    assert.equal(POPULAR_LIMIT, 9);
    assert.equal(popular.length, POPULAR_LIMIT);
    assert.deepEqual(
      popular.slice(0, POPULAR_ORDER.length),
      POPULAR_ORDER.map(([a, b]) => [a, b]),
    );
    assert.deepEqual(popular.slice(POPULAR_ORDER.length), [
      ['browserbase', 'browserusecloud'],
      ['browserbase', 'kernel'],
    ]);
    assert.deepEqual(others.slice(0, 5), [
      ['browserbase', 'hyperbrowser'],
      ['kernel', 'browserusecloud'],
      ['steel', 'browserbase'],
      ['anchorbrowser', 'hyperbrowser'],
      ['driver', 'kernel'],
    ]);
    for (const [a, b] of POPULAR_ORDER) assert.equal(isIndexedPair(a, b), true, `${a} vs ${b}`);
    assert.equal(
      popular.some(([a, b]) => a === 'notte' || b === 'notte'),
      false,
    );
    const shown = [...popular, ...others].map(([a, b]) => pairSlug(a, b));
    assert.equal(shown.length, pairs.length);
    assert.deepEqual(new Set(shown), new Set(pairs.map(([a, b]) => pairSlug(a, b))));
    assert.equal(new Set(shown).size, shown.length);
  });
});
