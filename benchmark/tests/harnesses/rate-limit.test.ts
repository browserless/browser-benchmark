// Tests the shared 429 retry: it waits as the provider asks, then retries, and gives up after its retry budget.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchWithRateLimitRetry, retryAfterMs, type FetchImpl } from '../../harnesses/rate-limit.js';

const rateLimited = (retryAfter = '0') =>
  new Response('slow down', { status: 429, headers: { 'retry-after': retryAfter } });

function scripted(responses: (() => Response)[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl: FetchImpl = async (url, init) => {
    calls.push({ url, init });
    return responses[Math.min(calls.length - 1, responses.length - 1)]();
  };
  return { fetchImpl, calls };
}

test('retryAfterMs reads seconds and HTTP dates, and ignores anything else', () => {
  assert.equal(retryAfterMs('3'), 3000);
  assert.equal(retryAfterMs('0'), 0);
  assert.equal(retryAfterMs(new Date(10_000).toUTCString(), 4_000), 6000);
  assert.equal(retryAfterMs(null), undefined);
  assert.equal(retryAfterMs('soon'), undefined);
});

test('fetchWithRateLimitRetry retries a 429 and returns the next answer', async () => {
  const { fetchImpl, calls } = scripted([rateLimited, rateLimited, () => new Response('ok', { status: 200 })]);
  const response = await fetchWithRateLimitRetry(fetchImpl, 'https://example.test/run', { method: 'POST', body: 'x' });
  assert.equal(response.status, 200);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(({ init }) => init?.method === 'POST' && init.body === 'x'));
});

test('fetchWithRateLimitRetry returns the last 429 once its retries run out', async () => {
  const { fetchImpl, calls } = scripted([rateLimited]);
  const response = await fetchWithRateLimitRetry(fetchImpl, 'https://example.test/run', {}, { retries: 2 });
  assert.equal(response.status, 429);
  assert.equal(calls.length, 3);
});

test('fetchWithRateLimitRetry leaves every other status to the caller', async () => {
  const { fetchImpl, calls } = scripted([() => new Response('down', { status: 503 })]);
  const response = await fetchWithRateLimitRetry(fetchImpl, 'https://example.test/run');
  assert.equal(response.status, 503);
  assert.equal(calls.length, 1);
});

test('fetchWithRateLimitRetry caps a long Retry-After and stops waiting on abort', async () => {
  const controller = new AbortController();
  const { fetchImpl } = scripted([() => rateLimited('3600')]);
  const started = Date.now();
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(
    fetchWithRateLimitRetry(
      fetchImpl,
      'https://example.test/run',
      { signal: controller.signal },
      { maxDelayMs: 5_000 },
    ),
    (error: Error) => error.name === 'AbortError',
  );
  assert.ok(Date.now() - started < 1_000);
});

test('sleep returns at once for a signal that was already aborted', async () => {
  const { sleep } = await import('../../harnesses/timing.js');
  const controller = new AbortController();
  controller.abort();
  const started = Date.now();
  await sleep(30_000, controller.signal);
  assert.ok(Date.now() - started < 100);
});

test('firecrawl-agent times the task from before a rate-limited job creation', async () => {
  const { firecrawlAgentHarness } = await import('../../harnesses/firecrawl-agent.js');
  const originalFetch = globalThis.fetch;
  let posts = 0;
  globalThis.fetch = (async () => {
    // The first create is refused for 0.2 seconds; the second returns an already-completed job.
    if (++posts === 1) return rateLimited('0.2');
    return new Response(JSON.stringify({ id: 'job1', status: 'completed', data: 'Tim Berners-Lee', creditsUsed: 0 }), {
      status: 200,
    });
  }) as typeof fetch;
  try {
    const result = await firecrawlAgentHarness.runTask({
      id: 'test-task',
      description: 'Who created the first web browser?',
      startingUrl: 'https://example.test',
      shape: 'read',
    });
    assert.equal(result.output, 'Tim Berners-Lee');
    assert.equal(posts, 2);
    assert.ok(result.executionTimeS >= 0.2, `executionTimeS ${result.executionTimeS}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
