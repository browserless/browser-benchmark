import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSummary } from './aggregate';
import { allPairs, pairRuns } from './compare';
import {
  COMPARE_INDEX_DESCRIPTION,
  COMPARE_INDEX_TITLE,
  pairMetrics,
  pairPageDescription,
  pairPageTitle,
} from './compare-copy';
import { loadPricing, loadTrack1Releases, preferredTrack1Run } from './loader';
import { providersAcrossRuns, type ProviderMetricId } from './provider-profile';

const FIGURES: ProviderMetricId[] = ['bypass', 'speed', 'failure', 'price'];

describe('compare page metadata copy', () => {
  it('keeps the index title and description within snippet limits', () => {
    assert.ok(COMPARE_INDEX_TITLE.length <= 60, COMPARE_INDEX_TITLE);
    assert.ok(COMPARE_INDEX_DESCRIPTION.length <= 160, String(COMPARE_INDEX_DESCRIPTION.length));
    assert.equal(COMPARE_INDEX_TITLE.includes('\u2014'), false);
    assert.equal(COMPARE_INDEX_DESCRIPTION.includes('\u2014'), false);
    assert.equal(COMPARE_INDEX_DESCRIPTION.toLowerCase().includes('independent'), false);
  });

  it('gives every pair a short unique description with one measured figure', () => {
    const runs = loadTrack1Releases();
    const providers = providersAcrossRuns(runs);
    const pricing = loadPricing();
    const pairs = allPairs(providers);
    const descriptions = new Set<string>();

    for (const [a, b] of pairs) {
      const title = pairPageTitle(a, b);
      assert.ok(title.length <= 60, title);
      assert.equal(title.endsWith('| Cloud Browser Benchmark'), true);
      assert.equal(title.includes('\u2014'), false);

      const selected = preferredTrack1Run(pairRuns(runs, a, b));
      const summary = selected ? buildSummary([selected], pricing) : null;
      const description = pairPageDescription(summary, a, b);
      assert.ok(description.length <= 155, `${description.length}: ${description}`);
      assert.equal(description.includes('\u2014'), false);
      assert.match(description, /open benchmark/i);
      assert.equal(description.toLowerCase().includes('independent'), false);

      if (summary) {
        const metrics = pairMetrics(summary, a, b);
        const metric = FIGURES.map((id) => metrics.find((candidate) => candidate.id === id)).find(
          (candidate) => candidate && candidate.a.value != null && candidate.b.value != null,
        );
        if (metric) {
          assert.ok(description.includes(metric.a.formatted), description);
          assert.ok(description.includes(metric.b.formatted), description);
        }
      }
      descriptions.add(description);
    }

    assert.equal(descriptions.size, pairs.length);
  });
});
