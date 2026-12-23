import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildInfrastructureRunPlan } from '../infrastructure-plan.js';
import { BASELINE_TARGETS, PROTECTED_TARGETS, type TargetCatalog } from '../providers/targets.js';
import type { Provider } from '../providers/types.js';

function provider(name: string, options: { stealthTogglable?: boolean; maxConcurrent?: number } = {}): Provider {
  return {
    name,
    envKeys: [`${name.toUpperCase()}_API_KEY`],
    ...options,
    setup: async () => {
      throw new Error('planner tests must not open provider sessions');
    },
  };
}

function configured(providers: Provider[]): NodeJS.ProcessEnv {
  return Object.fromEntries(providers.flatMap((candidate) => candidate.envKeys.map((key) => [key, 'test'])));
}

test('buildInfrastructureRunPlan rejects invalid selections', async (t) => {
  const available = [provider('first'), provider('second')];
  const env = configured(available);
  const baselineTarget = BASELINE_TARGETS[0].id;

  const cases: { name: string; values: Parameters<typeof buildInfrastructureRunPlan>[0]; error: RegExp }[] = [
    {
      name: 'unknown provider mixed with a valid provider',
      values: { provider: ['first', 'unknown-provider'] },
      error: /Unknown --provider.*unknown-provider/,
    },
    { name: 'invalid stealth tier', values: { provider: ['first'], stealth: 'maybe' }, error: /--stealth.*none.*full/ },
    {
      name: 'unsupported concurrency',
      values: { provider: ['first'], concurrency: '2' },
      error: /--concurrency.*1.*5/,
    },
    {
      name: 'sample size below explicitly requested concurrency',
      values: { provider: ['first'], concurrency: '5', n: '1' },
      error: /--n.*at least.*--concurrency/,
    },
    { name: 'zero sample size', values: { provider: ['first'], n: '0' }, error: /--n must be a positive integer/ },
    { name: 'negative sample size', values: { provider: ['first'], n: '-1' }, error: /--n must be a positive integer/ },
    {
      name: 'fractional sample size',
      values: { provider: ['first'], n: '1.5' },
      error: /--n must be a positive integer/,
    },
    {
      name: 'unsafe sample size',
      values: { provider: ['first'], n: '9007199254740992' },
      error: /--n must be a positive integer/,
    },
    {
      name: 'unknown target set',
      values: { provider: ['first'], targets: 'unknown-set' },
      error: /--targets.*baseline.*protected/,
    },
    {
      name: 'unknown target mixed with a valid target',
      values: { provider: ['first'], targets: 'baseline', target: [baselineTarget, 'unknown-target'] },
      error: /Unknown --target.*unknown-target/,
    },
    {
      name: 'target outside the applicable selected set',
      values: { provider: ['first'], stealth: 'none', target: [PROTECTED_TARGETS[0].id] },
      error: new RegExp(`Unknown --target.*${PROTECTED_TARGETS[0].id}`),
    },
  ];

  for (const scenario of cases) {
    await t.test(scenario.name, () => {
      assert.throws(() => buildInfrastructureRunPlan(scenario.values, available, env), scenario.error);
    });
  }
});

test('buildInfrastructureRunPlan materializes cells once in registry, tier, target, concurrency order', () => {
  const available = [provider('first'), provider('second')];
  const plan = buildInfrastructureRunPlan(
    {
      provider: ['second', 'first', 'second'],
      target: [PROTECTED_TARGETS[0].id, BASELINE_TARGETS[0].id, BASELINE_TARGETS[0].id],
      n: '5',
    },
    available,
    configured(available),
  );

  assert.equal(plan.sampleSize, 5);
  assert.deepEqual(
    plan.cells.map(
      ({ provider, stealth, target, concurrency }) => `${provider.name}:${stealth}:${target.id}:${concurrency}`,
    ),
    [
      `first:none:${BASELINE_TARGETS[0].id}:1`,
      `first:none:${BASELINE_TARGETS[0].id}:5`,
      `first:full:${PROTECTED_TARGETS[0].id}:1`,
      `first:full:${PROTECTED_TARGETS[0].id}:5`,
      `second:none:${BASELINE_TARGETS[0].id}:1`,
      `second:none:${BASELINE_TARGETS[0].id}:5`,
      `second:full:${PROTECTED_TARGETS[0].id}:1`,
      `second:full:${PROTECTED_TARGETS[0].id}:5`,
    ],
  );
});

test('buildInfrastructureRunPlan skips default concurrency levels above the sample size', () => {
  const available = [provider('first')];
  const plan = buildInfrastructureRunPlan(
    {
      provider: ['first'],
      stealth: 'none',
      targets: 'baseline',
      target: [BASELINE_TARGETS[0].id],
      n: '1',
    },
    available,
    configured(available),
  );

  assert.deepEqual(
    plan.cells.map(({ concurrency }) => concurrency),
    [1],
  );
  assert.deepEqual(
    plan.skips.map(({ cellCount, message }) => ({ cellCount, message })),
    [
      {
        cellCount: 1,
        message: 'SKIP: first @ concurrency=5 — --n=1 cannot exercise 5 concurrent sessions.',
      },
    ],
  );
});

test('buildInfrastructureRunPlan applies credentials, duplicate-tier, and concurrency eligibility once', () => {
  const limited = provider('limited', { stealthTogglable: false, maxConcurrent: 1 });
  const missing = provider('missing');
  const plan = buildInfrastructureRunPlan(
    { targets: 'baseline', target: [BASELINE_TARGETS[0].id] },
    [limited, missing],
    configured([limited]),
  );

  assert.deepEqual(
    plan.cells.map(
      ({ provider, stealth, target, concurrency }) => `${provider.name}:${stealth}:${target.id}:${concurrency}`,
    ),
    [`limited:none:${BASELINE_TARGETS[0].id}:1`],
  );
});

test('buildInfrastructureRunPlan rejects a selection with no runnable cells', () => {
  const available = [provider('missing')];
  assert.throws(
    () => buildInfrastructureRunPlan({ provider: ['missing'] }, available, {}),
    /No runnable Track 1 cells selected/,
  );
});

test('buildInfrastructureRunPlan keeps the default matrix single-page and can add multi-page baseline sessions', () => {
  const available = [provider('first')];
  const env = configured(available);
  const defaults = buildInfrastructureRunPlan({ provider: ['first'], stealth: 'none', n: '5' }, available, env);
  assert.ok(defaults.cells.every((cell) => cell.scenario === 'single-page' && cell.targets.length === 1));

  const multi = buildInfrastructureRunPlan(
    { provider: ['first'], stealth: 'none', scenario: 'multi-page', n: '5' },
    available,
    env,
  );
  assert.ok(multi.cells.length > 0);
  assert.ok(multi.cells.every((cell) => cell.scenario === 'multi-page' && cell.setName === 'baseline'));
  assert.ok(multi.cells.every((cell) => cell.targets.length >= 3 && cell.targets.length <= 5));
  assert.equal(multi.pagesPerSession, 4);

  const both = buildInfrastructureRunPlan(
    { provider: ['first'], stealth: 'none', scenario: 'both', n: '5' },
    available,
    env,
  );
  assert.ok(both.cells.some((cell) => cell.scenario === 'single-page'));
  assert.ok(both.cells.some((cell) => cell.scenario === 'multi-page'));
});

test('buildInfrastructureRunPlan uses one supplied monthly catalog for full stealth and protected controls', () => {
  const available = [provider('first')];
  const monthlyTarget = {
    id: 'monthly-protected',
    url: 'https://monthly.example.test/page',
    containsText: 'Monthly target',
    antibot: 'cloudflare',
  };
  const catalog: TargetCatalog = { baseline: BASELINE_TARGETS, protected: [monthlyTarget] };

  const full = buildInfrastructureRunPlan(
    { provider: ['first'], stealth: 'full', n: '1' },
    available,
    configured(available),
    catalog,
  );
  const control = buildInfrastructureRunPlan(
    { provider: ['first'], stealth: 'none', targets: 'protected', n: '1' },
    available,
    configured(available),
    catalog,
  );

  assert.deepEqual(
    full.cells.map(({ target }) => target),
    [monthlyTarget],
  );
  assert.deepEqual(
    control.cells.map(({ target }) => target),
    [monthlyTarget],
  );
});
