import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { SourceManifest } from '../../corpus/build-corpus.js';
import { readDecisions, readEntries, readValidationEvents } from '../../corpus/io.js';
import { preflightMonthly, type PreflightState } from '../../corpus/preflight.js';
import { VALIDATION_SCHEMA_VERSION, type MaterializedTarget, type ValidationEvent } from '../../corpus/schema.js';
import { verifyProductionMonthlySnapshot } from '../../corpus/snapshot.js';
import { activeCategories, loadTaxonomy } from '../../corpus/taxonomy.js';

async function realState(): Promise<PreflightState> {
  const [entries, decisions, validations, taxonomy, sources] = await Promise.all([
    readEntries('benchmark/corpus/data/entries.ndjson'),
    readDecisions('benchmark/corpus/state/decisions.ndjson'),
    readValidationEvents('benchmark/corpus/validation/events.ndjson'),
    loadTaxonomy('benchmark/corpus/taxonomy.json'),
    readFile('benchmark/corpus/sources.json', 'utf8').then((value) => JSON.parse(value) as SourceManifest),
  ]);
  return { entries, decisions, validations, taxonomy, sources };
}

type Result = Partial<ValidationEvent['result']>;

/** A fake validator: every target answers with a signed challenge page unless `override` says otherwise. */
function fakeValidator(override: (target: MaterializedTarget) => Result | undefined = () => undefined) {
  let count = 0;
  return async (target: MaterializedTarget): Promise<ValidationEvent> => {
    count += 1;
    return {
      schemaVersion: VALIDATION_SCHEMA_VERSION,
      id: `validation-preflight-test-${count}`,
      targetId: target.id,
      validatorVersion: 'preflight-test',
      result: {
        // Later than any committed validation or decision, so these always win; each fake request is one
        // second after the last, so a retry is the target's latest validation.
        checkedAt: new Date(Date.UTC(2099, 0, 1) + count * 1_000).toISOString(),
        finalUrl: target.url,
        redirectChain: [target.url],
        httpStatus: 403,
        observedCategories: [target.vendor],
        challengeCategories: [target.vendor],
        assertionPresent: false,
        authenticationDetected: false,
        paywallDetected: false,
        assertionCandidate: null,
        outcome: 'blocked',
        error: null,
        bodySha256: null,
        ...override(target),
      },
    };
  };
}

const options = { month: '2026-11', seed: 'preflight-test-seed' };

test('preflight keeps challenge-blocked targets and finishes in one round when everything passes', async () => {
  const state = await realState();
  const result = await preflightMonthly(state, { ...options, validate: fakeValidator() });
  assert.equal(result.rounds, 1);
  assert.equal(result.validated, 35);
  assert.deepEqual(result.quarantined, []);
  assert.deepEqual(result.inconclusive, []);
  verifyProductionMonthlySnapshot(
    result.snapshot,
    activeCategories(state.taxonomy).map(({ id }) => id),
  );
  assert.equal(result.validations.length, state.validations.length + 35);
  for (const target of result.snapshot.targets) assert.match(target.validationId, /^validation-preflight-test-/);
});

test('preflight quarantines a dead sampled target and refills only its slot from the same seed', async () => {
  const state = await realState();
  const baseline = await preflightMonthly(state, { ...options, validate: fakeValidator() });
  const dead = baseline.snapshot.targets.find(({ category }) => category === 'cloudflare')!;
  const result = await preflightMonthly(state, {
    ...options,
    validate: fakeValidator((target) => (target.id === dead.id ? { httpStatus: 404, outcome: 'unreachable' } : {})),
  });
  assert.equal(result.rounds, 2);
  assert.equal(result.validated, 36);
  assert.deepEqual(
    result.quarantined.map(({ id, reason }) => ({ id, reason })),
    [{ id: dead.id, reason: 'dead-page' }],
  );
  assert.equal(result.snapshot.seed, baseline.snapshot.seed);
  const ids = new Set(result.snapshot.targets.map(({ id }) => id));
  assert.equal(ids.has(dead.id), false);
  for (const { id } of baseline.snapshot.targets.filter(({ id }) => id !== dead.id)) assert.ok(ids.has(id), id);
  assert.equal(result.snapshot.categoryCounts.cloudflare, 5);
});

test('a reachable page without its assertion is stale, and an unreachable one is only inconclusive', async () => {
  const state = await realState();
  const baseline = await preflightMonthly(state, { ...options, validate: fakeValidator() });
  const [stale, flaky] = baseline.snapshot.targets.filter(({ category }) => category === 'akamai');
  const result = await preflightMonthly(state, {
    ...options,
    validate: fakeValidator((target) => {
      if (target.id === stale.id) return { httpStatus: 200, outcome: 'reachable' };
      if (target.id === flaky.id)
        return { httpStatus: null, outcome: 'error', finalUrl: null, observedCategories: [], error: 'timeout' };
      return {};
    }),
  });
  assert.deepEqual(
    result.quarantined.map(({ id, reason }) => ({ id, reason })),
    [{ id: stale.id, reason: 'stale-assertion' }],
  );
  assert.deepEqual(
    result.inconclusive.map(({ id, reason }) => ({ id, reason })),
    [{ id: flaky.id, reason: 'timeout' }],
  );
  assert.ok(result.snapshot.targets.some(({ id }) => id === flaky.id));
});

test('only another vendor challenge counts as a category change', async () => {
  const state = await realState();
  const baseline = await preflightMonthly(state, { ...options, validate: fakeValidator() });
  const [cdnOnly, cdnBlocked, challenged] = baseline.snapshot.targets.filter(({ category }) => category === 'datadome');
  const result = await preflightMonthly(state, {
    ...options,
    validate: fakeValidator((target) => {
      if (target.id === cdnOnly.id)
        return {
          httpStatus: 200,
          outcome: 'reachable',
          assertionPresent: true,
          observedCategories: ['cloudflare'],
          challengeCategories: [],
        };
      // A generic edge 403 still carries the CDN's header or cookie, but no challenge page.
      if (target.id === cdnBlocked.id) return { observedCategories: ['cloudflare'], challengeCategories: [] };
      if (target.id === challenged.id)
        return { observedCategories: ['cloudflare'], challengeCategories: ['cloudflare'] };
      return {};
    }),
  });
  assert.deepEqual(
    result.quarantined.map(({ id, reason }) => ({ id, reason })),
    [{ id: challenged.id, reason: 'category-changed' }],
  );
  assert.ok(result.snapshot.targets.some(({ id }) => id === cdnOnly.id));
  assert.ok(result.snapshot.targets.some(({ id }) => id === cdnBlocked.id));
});

test('a target that fails once and then answers is retried rather than reported', async () => {
  const state = await realState();
  const baseline = await preflightMonthly(state, { ...options, validate: fakeValidator() });
  const flaky = baseline.snapshot.targets.find(({ category }) => category === 'perimeterx')!;
  let attempts = 0;
  const result = await preflightMonthly(state, {
    ...options,
    validate: fakeValidator((target) => {
      if (target.id !== flaky.id || attempts++ > 0) return {};
      return { httpStatus: 503, outcome: 'unreachable' };
    }),
  });
  assert.equal(attempts, 2);
  assert.deepEqual(result.inconclusive, []);
  assert.deepEqual(result.quarantined, []);
  assert.ok(result.snapshot.targets.some(({ id }) => id === flaky.id));
});

test('a deterministic 4xx is reported as inconclusive without a second request', async () => {
  const state = await realState();
  const baseline = await preflightMonthly(state, { ...options, validate: fakeValidator() });
  const refused = baseline.snapshot.targets.find(({ category }) => category === 'cloudflare')!;
  let attempts = 0;
  const result = await preflightMonthly(state, {
    ...options,
    validate: fakeValidator((target) => {
      if (target.id !== refused.id) return {};
      attempts += 1;
      return { httpStatus: 451, outcome: 'unreachable' };
    }),
  });
  assert.equal(attempts, 1);
  assert.deepEqual(
    result.inconclusive.map(({ id, reason }) => ({ id, reason })),
    [{ id: refused.id, reason: 'http-451' }],
  );
});

test('preflight fails closed when quarantines leave a category below its quota', async () => {
  const state = await realState();
  await assert.rejects(
    () =>
      preflightMonthly(state, {
        ...options,
        validate: fakeValidator((target) =>
          target.vendor === 'kasada' ? { httpStatus: 404, outcome: 'unreachable' } : {},
        ),
      }),
    /kasada has \d+ eligible targets/,
  );
});
