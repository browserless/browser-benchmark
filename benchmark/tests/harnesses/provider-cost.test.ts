// Tests how Track 2 harnesses turn each provider's billing data into per-task cost fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import pricing from '../../pricing.json' with { type: 'json' };
import { computeTotalTaskCostUsd } from '../../harnesses/session-cost.js';
import { browserUseCosts } from '../../harnesses/browser-use-cloud.js';
import { isoDurationSeconds } from '../../harnesses/notte.js';
import { pollUntilDone } from '../../harnesses/poll.js';
import type { TaskResult } from '../../../shared/results-schema.js';

const base: TaskResult = { success: true, executionTimeS: 10, errorType: 'none' };

test("computeTotalTaskCostUsd prefers the provider's own whole-task charge", () => {
  assert.equal(computeTotalTaskCostUsd({ ...base, providerTotalCostUsd: 0.2, browserSessionCostUsd: 0.01 }, 0.5), 0.2);
});

test('computeTotalTaskCostUsd leaves a browser-time estimate alone undefined', () => {
  assert.equal(computeTotalTaskCostUsd({ ...base, browserSessionCostUsd: 0.01 }, undefined), undefined);
});

test('computeTotalTaskCostUsd still adds model or step cost to browser time', () => {
  assert.equal(computeTotalTaskCostUsd({ ...base, browserSessionCostUsd: 0.25 }, 0.5), 0.75);
  assert.equal(
    computeTotalTaskCostUsd({ ...base, browserSessionCostUsd: 0.25, agentStepCostUsd: 0.25 }, undefined),
    0.5,
  );
});

test('browserUseCosts reads the session totals Browser Use reports as decimal strings', () => {
  assert.deepEqual(browserUseCosts({ totalCostUsd: '0.2102', browserCostUsd: '0.0010', proxyCostUsd: '0.0005' }), {
    browserSessionCostUsd: 0.0015,
    providerTotalCostUsd: 0.2102,
  });
});

test('browserUseCosts leaves missing or malformed figures undefined', () => {
  assert.deepEqual(browserUseCosts({ totalCostUsd: 'n/a', browserCostUsd: '0.001' }), {
    browserSessionCostUsd: undefined,
    providerTotalCostUsd: undefined,
  });
});

test('isoDurationSeconds parses the session durations Notte reports', () => {
  assert.equal(isoDurationSeconds('PT14.330251S'), 14.330251);
  assert.equal(isoDurationSeconds('PT1M5S'), 65);
  assert.equal(isoDurationSeconds('PT1H'), 3600);
  assert.equal(isoDurationSeconds('PT'), undefined);
  assert.equal(isoDurationSeconds('14 seconds'), undefined);
  assert.equal(isoDurationSeconds(undefined), undefined);
});

test('pollUntilDone keeps the credits Firecrawl reports for a finished job', async () => {
  const initialRes = new Response(JSON.stringify({ id: 'job1', status: 'completed', data: 'x', creditsUsed: 12 }));
  const result = await pollUntilDone(initialRes, { statusUrl: () => 'https://example.test/status', headers: {} });
  assert.equal(result.providerCreditsUsed, 12);
});

test('firecrawl-agent prices reported credits at the per-credit rate in pricing.json', async () => {
  const { firecrawlAgentHarness } = await import('../../harnesses/firecrawl-agent.js');
  const usdPerCredit = pricing.providers.firecrawl.track2_credit_pricing.usd_per_credit;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ id: 'job1', status: 'completed', data: 'answer', creditsUsed: 50 }))) as typeof fetch;
  try {
    const result = await firecrawlAgentHarness.runTask({
      id: 'test-task',
      description: 'Who created the first web browser?',
      startingUrl: 'https://example.test',
      shape: 'read',
    });
    assert.equal(result.providerCreditsUsed, 50);
    assert.equal(result.providerTotalCostUsd, 50 * usdPerCredit);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('firecrawl-agent re-reads a finished job whose credits arrive after completion', async () => {
  const { firecrawlAgentHarness } = await import('../../harnesses/firecrawl-agent.js');
  const originalFetch = globalThis.fetch;
  const methods: string[] = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    methods.push(init?.method ?? 'GET');
    // The create already reports the job complete, without credits; the re-read has them.
    const body = methods.length === 1 ? { id: 'job1', status: 'completed', data: 'x' } : { creditsUsed: 4 };
    return new Response(JSON.stringify(body));
  }) as typeof fetch;
  try {
    const result = await firecrawlAgentHarness.runTask({
      id: 'test-task',
      description: 'Who created the first web browser?',
      startingUrl: 'https://example.test',
      shape: 'read',
    });
    assert.deepEqual(methods, ['POST', 'GET']);
    assert.equal(result.providerCreditsUsed, 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
