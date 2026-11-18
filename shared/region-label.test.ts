// Verifies canonical runner-region identifiers and their human-facing labels.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatRunnerRegion, normalizeRunnerRegion } from './region-label.js';

test('normalizeRunnerRegion uses lowercase kebab-case', () => {
  assert.equal(normalizeRunnerRegion(' US WEST '), 'us-west');
  assert.equal(normalizeRunnerRegion('EU_West'), 'eu-west');
});

test('formatRunnerRegion uses uppercase geographic acronyms and title-cased words', () => {
  assert.equal(formatRunnerRegion('us-west'), 'US West');
  assert.equal(formatRunnerRegion('us-east'), 'US East');
  assert.equal(formatRunnerRegion('eu-west'), 'EU West');
  assert.equal(formatRunnerRegion('unknown'), 'Unknown');
});
