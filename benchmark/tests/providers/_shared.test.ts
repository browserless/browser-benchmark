// Tests _shared.ts's fetch helpers and the one rate-limit retry policy every Track 1 provider gets. Mocked fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchJsonOrThrow,
  fetchOrThrow,
  isRateLimitError,
  rateLimitClock,
  retryOnRateLimit,
  RATE_LIMIT_RETRY_POLICY,
} from '../../providers/_shared.js';

test('fetchJsonOrThrow returns the parsed body on a 2xx response', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ id: 'abc' }), { status: 200 })) as typeof fetch;
  try {
    const body = await fetchJsonOrThrow<{ id: string }>('https://example.test', {}, 'testprovider');
    assert.equal(body.id, 'abc');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchJsonOrThrow throws with the provider name and response body on a non-2xx response', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('plan does not support this', { status: 402 })) as typeof fetch;
  try {
    await assert.rejects(
      () => fetchJsonOrThrow('https://example.test', {}, 'testprovider'),
      /testprovider request failed: 402 plan does not support this/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchOrThrow keeps the status in the error so a 429 teardown is retryable', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('slow down', { status: 429 })) as typeof fetch;
  try {
    await assert.rejects(
      () => fetchOrThrow('https://example.test', {}, 'testprovider'),
      (err: unknown) => isRateLimitError(err) && /testprovider request failed: 429 slow down/.test(String(err)),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('isRateLimitError recognizes a 429 from a status field or the message, and nothing else', () => {
  assert.equal(isRateLimitError({ status: 429 }), true);
  assert.equal(isRateLimitError({ statusCode: 429 }), true);
  assert.equal(isRateLimitError({ response: { status: 429 } }), true);
  assert.equal(isRateLimitError(new Error('Unexpected server response: 429')), true);
  assert.equal(isRateLimitError(new Error('Rate limit exceeded: 200 sessions per hour')), true);
  assert.equal(isRateLimitError(new Error('429 Too Many Requests')), true);
  // A plan's usage or concurrency cap is an account error, not something waiting fixes.
  assert.equal(isRateLimitError(new Error("401 Unauthorized: You've reached the units usage limit")), false);
  assert.equal(isRateLimitError(new Error('concurrency limit reached for your plan')), false);
  assert.equal(isRateLimitError({ status: 503 }), false);
  assert.equal(isRateLimitError(new Error('session 14290 failed')), false);
  assert.equal(isRateLimitError(undefined), false);
});

test('retryOnRateLimit: succeeds on the first attempt without waiting', async (t) => {
  const sleep = t.mock.method(rateLimitClock, 'sleep', async () => {});
  assert.equal(await retryOnRateLimit(async () => 'ok'), 'ok');
  assert.equal(sleep.mock.callCount(), 0);
});

test('retryOnRateLimit: never retries an error that is not a rate limit', async (t) => {
  const sleep = t.mock.method(rateLimitClock, 'sleep', async () => {});
  let calls = 0;
  await assert.rejects(
    () =>
      retryOnRateLimit(async () => {
        calls++;
        throw new Error('401 Unauthorized');
      }),
    /401 Unauthorized/,
  );
  assert.equal(calls, 1);
  assert.equal(sleep.mock.callCount(), 0);
});

test('retryOnRateLimit: backs off exponentially with jitter and succeeds once the limit clears', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const delays: number[] = [];
  t.mock.method(rateLimitClock, 'sleep', async (ms: number) => void delays.push(ms));
  let calls = 0;
  const result = await retryOnRateLimit(async () => {
    if (++calls < 4) throw Object.assign(new Error('rate limited'), { status: 429 });
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.deepEqual(delays, [5_000, 10_000, 20_000]);
});

test("retryOnRateLimit: caps each wait and gives up after the policy's retries with the final error", async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const delays: number[] = [];
  t.mock.method(rateLimitClock, 'sleep', async (ms: number) => void delays.push(ms));
  let calls = 0;
  await assert.rejects(
    () =>
      retryOnRateLimit(async () => {
        calls++;
        throw new Error(`429 attempt ${calls}`);
      }),
    new RegExp(`429 attempt ${RATE_LIMIT_RETRY_POLICY.maxRetries + 1}`),
  );
  assert.equal(calls, RATE_LIMIT_RETRY_POLICY.maxRetries + 1);
  assert.deepEqual(delays, [5_000, 10_000, 20_000, 40_000, 80_000, 160_000]);
  assert.ok(delays.every((ms) => ms <= RATE_LIMIT_RETRY_POLICY.maxDelayMs));
});
