// Tests region.ts — the measurement-origin resolution Track 1's latency numbers are only comparable within.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRegion, spansMultipleRegions, UNKNOWN_REGION } from '../region.js';

test('resolveRegion: returns the declared region in lowercase kebab-case', () => {
  assert.equal(resolveRegion({ BENCHMARK_REGION: 'US-East' }), 'us-east');
  assert.equal(resolveRegion({ BENCHMARK_REGION: 'US WEST' }), 'us-west');
  assert.equal(resolveRegion({ BENCHMARK_REGION: 'EU_West' }), 'eu-west');
});

test('resolveRegion: trims surrounding whitespace', () => {
  assert.equal(resolveRegion({ BENCHMARK_REGION: '  eu-west  ' }), 'eu-west');
});

test('resolveRegion: unset yields the explicit unknown sentinel, never an empty string', () => {
  assert.equal(resolveRegion({}), UNKNOWN_REGION);
});

test('resolveRegion: an all-whitespace value is treated as unset, not as a region named " "', () => {
  assert.equal(resolveRegion({ BENCHMARK_REGION: '   ' }), UNKNOWN_REGION);
  assert.equal(resolveRegion({ BENCHMARK_REGION: '___' }), UNKNOWN_REGION);
});

test('resolveRegion: never infers a region — an unset value stays unknown even with other env hints present', () => {
  // a geo-IP/cloud-metadata guess would add a network call and could mislabel a run; contract is declared-or-unknown
  const env = { AWS_REGION: 'ap-southeast-2', GITHUB_ACTIONS: 'true' };
  assert.equal(resolveRegion(env), UNKNOWN_REGION);
});

test('spansMultipleRegions: false for a single region and for an empty set', () => {
  assert.equal(spansMultipleRegions(['us-east', 'us-east']), false);
  assert.equal(spansMultipleRegions([]), false);
});

test('spansMultipleRegions: true across two declared regions', () => {
  assert.equal(spansMultipleRegions(['us-east', 'eu-west']), true);
});

test('spansMultipleRegions: unknown counts as its own region, so mixing it in is still a span', () => {
  // Pooling a labelled run with an unlabelled one is exactly as incomparable as pooling two labelled ones.
  assert.equal(spansMultipleRegions(['us-east', UNKNOWN_REGION]), true);
});
