import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleMonthly } from '../../corpus/sample-monthly.js';
import {
  readMonthlySnapshot,
  resolveSnapshotActiveCategories,
  verifyMonthlySnapshot,
  verifyProductionMonthlySnapshot,
} from '../../corpus/snapshot.js';
import { objectHash, readCorpus } from '../../corpus/io.js';
import { targetCatalogFromSnapshot } from '../../providers/targets.js';
import { buildInfrastructureRunPlan } from '../../infrastructure-plan.js';
import type { Provider } from '../../providers/types.js';
import { CORPUS_SCHEMA_VERSION, materializedTargetSchema, type MaterializedTarget } from '../../corpus/schema.js';

function entry(index: number): MaterializedTarget {
  return materializedTargetSchema.parse({
    schemaVersion: CORPUS_SCHEMA_VERSION,
    id: `cloudflare-${index}`,
    url: `https://cloudflare-${index}.example.test/page`,
    domain: `cloudflare-${index}.example.test`,
    vendor: 'cloudflare',
    mechanisms: ['bot-management'],
    pageType: 'other',
    industry: null,
    containsText: `content-${index}`,
    classificationConfidence: 'high',
    status: 'eligible',
    quarantineReason: null,
    sourceId: 'test',
    firstSeenAt: '2026-09-01T00:00:00.000Z',
    lastVerifiedAt: '2026-09-02T00:00:00.000Z',
    lastValidationId: `validation-${index}`,
    note: null,
  });
}

test('snapshot verification accepts intact samples and rejects tampering', () => {
  const snapshot = sampleMonthly(
    Array.from({ length: 5 }, (_, index) => entry(index)),
    {
      month: '2026-10',
      seed: 'fixed',
      perCategory: 5,
      categories: ['cloudflare'],
    },
  );
  assert.deepEqual(verifyMonthlySnapshot(snapshot), snapshot);
  assert.throws(() => verifyMonthlySnapshot({ ...snapshot, seed: 'tampered' }), /snapshot hash mismatch/);
});

test('production verification requires a non-empty fixed quota of five', () => {
  const production = sampleMonthly(
    Array.from({ length: 5 }, (_, index) => entry(index)),
    {
      month: '2026-10',
      seed: 'fixed',
      perCategory: 5,
      categories: ['cloudflare'],
    },
  );
  assert.deepEqual(verifyProductionMonthlySnapshot(production, ['cloudflare']), production);
  assert.throws(() => verifyProductionMonthlySnapshot(production, ['akamai', 'cloudflare']), /missing \[akamai\]/);
  assert.throws(() => verifyProductionMonthlySnapshot(production, ['akamai']), /unexpected \[cloudflare\]/);
  const scoped = sampleMonthly(
    Array.from({ length: 5 }, (_, index) => entry(index)),
    {
      month: '2026-10',
      seed: 'fixed',
      perCategory: 3,
      categories: ['cloudflare'],
    },
  );
  assert.throws(() => verifyProductionMonthlySnapshot(scoped, ['cloudflare']), /fixed quota of 5/);
  const emptyContent = {
    schemaVersion: production.schemaVersion,
    samplerVersion: production.samplerVersion,
    month: production.month,
    seed: production.seed,
    corpusVersion: production.corpusVersion,
    taxonomyHash: production.taxonomyHash,
    generatedAt: production.generatedAt,
    perCategory: production.perCategory,
    categoryCounts: {},
    targets: [],
  };
  assert.throws(
    () => verifyProductionMonthlySnapshot({ ...emptyContent, snapshotHash: objectHash(emptyContent) }, []),
    /non-empty fixed quota/,
  );
});

test('the real snapshot resolves the exact active category set from its trusted taxonomy hash', async () => {
  const snapshot = await readMonthlySnapshot('benchmark/corpus/snapshots/2026-10.json');
  assert.deepEqual(
    (await resolveSnapshotActiveCategories(snapshot)).sort(),
    Object.keys(snapshot.categoryCounts).sort(),
  );
  await assert.rejects(
    () => resolveSnapshotActiveCategories({ ...snapshot, taxonomyHash: '0'.repeat(64) }),
    /no trusted taxonomy matches/,
  );
});

test('the real October snapshot rotates avoidable categories in November', async () => {
  const [entries, october] = await Promise.all([
    readCorpus('benchmark/corpus/generated/stealth-urls.ndjson'),
    readMonthlySnapshot('benchmark/corpus/snapshots/2026-10.json'),
  ]);
  const november = sampleMonthly(entries, {
    month: '2026-11',
    perCategory: 5,
    categories: Object.keys(october.categoryCounts),
    corpusVersion: october.corpusVersion,
    taxonomyHash: october.taxonomyHash,
    recentSnapshots: [october],
  });
  const octoberIds = new Set(october.targets.map(({ id }) => id));
  for (const category of ['akamai', 'cloudflare', 'datadome', 'perimeterx']) {
    assert.equal(
      november.targets.filter((target) => target.category === category && octoberIds.has(target.id)).length,
      0,
      category,
    );
  }
});

test('the real October snapshot plans the identical 35 targets for stealth and protected control', async () => {
  const snapshot = await readMonthlySnapshot('benchmark/corpus/snapshots/2026-10.json');
  const catalog = targetCatalogFromSnapshot(snapshot);
  const provider: Provider = {
    name: 'dry-run',
    envKeys: ['DRY_RUN_KEY'],
    setup: async () => {
      throw new Error('dry-run planner must not open provider sessions');
    },
  };
  const env = { DRY_RUN_KEY: 'configured' };
  const stealth = buildInfrastructureRunPlan(
    { provider: ['dry-run'], stealth: 'full', n: '1' },
    [provider],
    env,
    catalog,
  );
  const control = buildInfrastructureRunPlan(
    { provider: ['dry-run'], stealth: 'none', targets: 'protected', n: '1' },
    [provider],
    env,
    catalog,
  );
  assert.equal(stealth.cells.length, 35);
  assert.deepEqual(
    stealth.cells.map(({ target }) => target.id),
    control.cells.map(({ target }) => target.id),
  );
});
