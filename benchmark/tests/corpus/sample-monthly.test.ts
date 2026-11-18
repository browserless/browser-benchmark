import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleMonthly } from '../../corpus/sample-monthly.js';
import { CORPUS_SCHEMA_VERSION, materializedTargetSchema, type MaterializedTarget } from '../../corpus/schema.js';

function entry(category: string, index: number, status: MaterializedTarget['status'] = 'eligible'): MaterializedTarget {
  return materializedTargetSchema.parse({
    schemaVersion: CORPUS_SCHEMA_VERSION,
    id: `${category}-${index}`,
    url: `https://${category}-${index}.example.test/page`,
    domain: `${category}-${index}.example.test`,
    vendor: category,
    mechanisms: ['bot-management'],
    pageType: 'other',
    industry: null,
    containsText: status === 'eligible' ? `content-${index}` : null,
    classificationConfidence: 'high',
    status,
    quarantineReason: status === 'quarantined' ? 'manual-review' : null,
    sourceId: 'test',
    firstSeenAt: '2026-09-01T00:00:00.000Z',
    lastVerifiedAt: status === 'eligible' ? '2026-09-02T00:00:00.000Z' : null,
    lastValidationId: status === 'eligible' ? `validation-${category}-${index}` : null,
    note: null,
  });
}

const categories = ['akamai', 'cloudflare'];
const pool = categories.flatMap((category) => Array.from({ length: 8 }, (_, index) => entry(category, index)));

test('monthly selection is byte-reproducible and selects a fixed quota per category', () => {
  const options = {
    month: '2026-10',
    seed: 'fixed-seed',
    perCategory: 5,
    categories,
    corpusVersion: 'a'.repeat(64),
    taxonomyHash: 'b'.repeat(64),
  };
  const first = sampleMonthly(pool, options);
  const second = sampleMonthly([...pool].reverse(), options);
  assert.deepEqual(first, second);
  assert.equal(first.targets.length, 10);
  assert.deepEqual(first.categoryCounts, { akamai: 5, cloudflare: 5 });
  assert.equal(new Set(first.targets.map(({ id }) => id)).size, first.targets.length);
  for (const category of categories) {
    assert.equal(first.targets.filter((target) => target.category === category).length, 5);
  }
});

test('changing the recorded seed changes the deterministic selection and snapshot identity', () => {
  const first = sampleMonthly(pool, { month: '2026-10', seed: 'first', perCategory: 5, categories });
  const second = sampleMonthly(pool, { month: '2026-10', seed: 'second', perCategory: 5, categories });
  assert.notDeepEqual(
    first.targets.map(({ id }) => id),
    second.targets.map(({ id }) => id),
  );
  assert.notEqual(first.snapshotHash, second.snapshotHash);
});

test('recent selections are avoided while enough fresh targets remain', () => {
  const first = sampleMonthly(pool, { month: '2026-10', seed: 'fixed', perCategory: 3, categories });
  const second = sampleMonthly(pool, {
    month: '2026-11',
    seed: 'fixed',
    perCategory: 3,
    categories,
    recentSnapshots: [first],
  });
  const firstIds = new Set(first.targets.map(({ id }) => id));
  assert.ok(second.targets.every(({ id }) => !firstIds.has(id)));
});

test('sampler prefers distinct domains and uses same-domain pages only as a fallback', () => {
  const sharedDomainRows = [entry('ticketmaster', 0), entry('ticketmaster', 1), entry('ticketmaster', 2)].map(
    (row) => ({
      ...row,
      domain: 'ticketmaster.com',
    }),
  );
  const mixedSnapshot = sampleMonthly([...sharedDomainRows, entry('ticketmaster', 3), entry('ticketmaster', 4)], {
    month: '2026-10',
    seed: 'fixed',
    perCategory: 3,
    categories: ['ticketmaster'],
  });
  assert.equal(new Set(mixedSnapshot.targets.map(({ domain }) => domain)).size, 3);

  const fallbackSnapshot = sampleMonthly(sharedDomainRows, {
    month: '2026-10',
    seed: 'fixed',
    perCategory: 3,
    categories: ['ticketmaster'],
  });
  assert.equal(fallbackSnapshot.targets.length, 3);
  assert.equal(new Set(fallbackSnapshot.targets.map(({ domain }) => domain)).size, 1);
});

test('candidate and quarantined rows are never sampled', () => {
  const rows = [
    ...Array.from({ length: 3 }, (_, index) => entry('akamai', index)),
    entry('akamai', 10, 'candidate'),
    entry('akamai', 11, 'quarantined'),
  ];
  const snapshot = sampleMonthly(rows, {
    month: '2026-10',
    perCategory: 3,
    categories: ['akamai'],
  });
  assert.deepEqual(snapshot.targets.map(({ id }) => id).sort(), ['akamai-0', 'akamai-1', 'akamai-2']);
});

test('generic runtime fallbacks are not accepted as real-content assertions', () => {
  const generic = ['JavaScript is disabled', ' JavaScript is disabled. ', '   '].map((containsText, offset) => ({
    ...entry('aws-waf', 10),
    id: `aws-waf-generic-${offset}`,
    containsText,
  }));
  const rows = [...Array.from({ length: 5 }, (_, index) => entry('aws-waf', index)), ...generic];
  const snapshot = sampleMonthly(rows, {
    month: '2026-10',
    seed: 'fixed',
    perCategory: 5,
    categories: ['aws-waf'],
  });
  assert.ok(generic.every((candidate) => snapshot.targets.every(({ id }) => id !== candidate.id)));
});

test('sampler fails closed when a category has fewer eligible targets than its quota', () => {
  assert.throws(
    () =>
      sampleMonthly([entry('kasada', 0), entry('kasada', 1)], {
        month: '2026-10',
        perCategory: 3,
        categories: ['kasada'],
      }),
    /kasada has 2 eligible targets with complete content evidence; 3 are required/,
  );
});
