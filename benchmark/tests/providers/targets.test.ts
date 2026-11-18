// Tests target-set invariants (every target assertable, protection tagged correctly) and stealth-tier -> target-set defaults.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BASELINE_TARGETS, PROTECTED_TARGETS, defaultTargetSetFor, targetSet } from '../../providers/targets.js';

test('every target carries a containsText assertion', () => {
  // Without one, a soft bot-block (HTTP 200 + challenge page) would count as a successful navigation.
  for (const t of [...BASELINE_TARGETS, ...PROTECTED_TARGETS]) {
    assert.ok(t.containsText && t.containsText.trim().length > 0, `${t.id} has no containsText`);
  }
});

test('every protected target names its bot-defense vendor; no baseline target does', () => {
  for (const t of PROTECTED_TARGETS) assert.ok(t.antibot, `${t.id} is in the protected set but has no antibot`);
  for (const t of BASELINE_TARGETS) assert.equal(t.antibot, undefined, `${t.id} is baseline but claims an antibot`);
});

test('protected set spans several vendors, so one stealth stack cannot ace it by defeating one product', () => {
  const vendors = new Set(PROTECTED_TARGETS.map((t) => t.antibot));
  assert.ok(vendors.size >= 5, `expected >=5 distinct antibot vendors, got ${[...vendors].join(', ')}`);
});

test('target ids are unique within and across sets', () => {
  const ids = [...BASELINE_TARGETS, ...PROTECTED_TARGETS].map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('no baseline target is a trivial placeholder page', () => {
  // example.com is the documented trivial-URL bias this suite exists to fix; it must not reappear here.
  for (const t of BASELINE_TARGETS) assert.doesNotMatch(t.url, /example\.(com|org|net)/);
});

test('Zara target uses the current denim overshirt product', () => {
  const target = PROTECTED_TARGETS.find(({ id }) => id === 'zara-product');
  assert.equal(target?.url, 'https://www.zara.com/us/en/trf-crop-denim-overshirt-p04730070.html?v1=554688630');
  assert.equal(target?.containsText, 'TRF CROPPED DENIM OVERSHIRT');
});

test('protected-target documentation lists every manifest target', () => {
  const readme = readFileSync(new URL('../../tasks/README.md', import.meta.url), 'utf8');
  const table = readme.match(/### Every target\n\n([\s\S]+?)\n\n\*\*Provenance:\*\*/)?.[1] ?? '';
  const documentedIds = [...table.matchAll(/^\| `([^`]+)`/gm)].map((match) => match[1]).filter((id) => id !== 'id');
  assert.deepEqual(
    documentedIds,
    PROTECTED_TARGETS.map(({ id }) => id),
  );
});

test('stealth tiers default to their matching target set', () => {
  assert.equal(defaultTargetSetFor('none'), 'baseline');
  assert.equal(defaultTargetSetFor('full'), 'protected');
});

test('targetSet resolves both names to the right list', () => {
  assert.equal(targetSet('baseline'), BASELINE_TARGETS);
  assert.equal(targetSet('protected'), PROTECTED_TARGETS);
});
