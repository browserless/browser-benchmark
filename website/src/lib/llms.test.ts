import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { allPairs, FIRST_WAVE_PAIRS, isIndexedPair, pairRuns, pairSlug } from './compare';
import { fmtDate, formatRunnerRegion } from './format';
import { buildLlmsTxt } from './llms';
import { loadTrack1Releases } from './loader';
import { providersAcrossRuns } from './provider-profile';
import { SITE_URL } from './site';
import { buildBenchmarkVersions, defaultView } from './versions';

describe('buildLlmsTxt', () => {
  it('summarizes the default published view without inventing figures', () => {
    const text = buildLlmsTxt();
    const { summary } = defaultView(buildBenchmarkVersions());
    const releases = loadTrack1Releases();

    assert.match(text, /^# Cloud Browser Benchmark/m);
    assert.match(text, /Browserless maintains the benchmark and is also measured/);
    assert.match(text, /https:\/\/cloudbrowserbenchmark.com\//);
    assert.match(text, /https:\/\/cloudbrowserbenchmark.com\/about\//);
    assert.match(text, /https:\/\/cloudbrowserbenchmark.com\/other-benchmarks\//);
    assert.match(text, /https:\/\/cloudbrowserbenchmark.com\/other-benchmarks\.md/);
    assert.match(text, /https:\/\/cloudbrowserbenchmark.com\/other-benchmarks\/stealth-bench-v2\.md/);
    assert.match(text, /https:\/\/cloudbrowserbenchmark.com\/providers\/browserbase\//);
    assert.match(text, /## Compare/);
    assert.match(text, /feature matrix from each provider's public docs/);
    const indexed = allPairs(providersAcrossRuns(releases)).filter(
      ([a, b]) => isIndexedPair(a, b) && pairRuns(releases, a, b).length > 0,
    );
    assert.equal(indexed.length, FIRST_WAVE_PAIRS.length);
    for (const [a, b] of indexed) {
      assert.match(text, new RegExp(`${SITE_URL}/compare/${pairSlug(a, b)}/`.replaceAll('/', '\\/')));
    }
    assert.equal(text.includes(`${SITE_URL}/compare/notte-vs-steel/`), false);
    assert.ok(text.includes(`- [Compare providers](${SITE_URL}/compare/):`));
    assert.match(text, /https:\/\/github.com\/browserless\/browser-benchmark\/blob\/main\/official_results\//);
    assert.equal(text.includes('\u2014'), false);
    assert.match(
      text,
      new RegExp(
        `Default homepage view: ${fmtDate(summary.meta.timestamp)}, ${formatRunnerRegion(summary.meta.region)}`,
      ),
    );
    assert.match(text, /Median full round trip, baseline targets, concurrency 1, lower is better:/);
    assert.match(text, /Median in-session navigation, baseline targets, concurrency 1, lower is better:/);
    for (const run of releases) {
      assert.match(text, new RegExp(run.fileName.replaceAll('.', '\\.')));
    }
  });
});
