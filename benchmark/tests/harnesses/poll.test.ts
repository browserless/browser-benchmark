// Tests poll.ts's terminal-state detection, output extraction, error surfacing, and abort handling. Mocked fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pollUntilDone, sleep } from '../../harnesses/poll.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

test('pollUntilDone returns agent-error with the real message when job creation fails', async () => {
  const initialRes = new Response('rate limit exceeded', { status: 429 });
  const result = await pollUntilDone(initialRes, {
    statusUrl: () => 'https://example.test/status',
    headers: {},
  });
  assert.equal(result.success, false);
  assert.equal(result.errorType, 'agent-error');
  assert.match(result.errorMessage ?? '', /429 rate limit exceeded/);
});

test('pollUntilDone extracts output from the data field on immediate success', async () => {
  const initialRes = jsonResponse({ id: 'job1', status: 'completed', data: 'Tim Berners-Lee' });
  const result = await pollUntilDone(initialRes, {
    statusUrl: () => 'https://example.test/status',
    headers: {},
  });
  assert.equal(result.success, true);
  assert.equal(result.errorType, 'none');
  assert.equal(result.output, 'Tim Berners-Lee');
  assert.equal(result.providerRunId, 'job1');
});

test('pollUntilDone stringifies a non-string data field', async () => {
  const initialRes = jsonResponse({ id: 'job1', status: 'completed', data: { answer: 42 } });
  const result = await pollUntilDone(initialRes, {
    statusUrl: () => 'https://example.test/status',
    headers: {},
  });
  assert.equal(result.output, JSON.stringify({ answer: 42 }));
});

test('pollUntilDone polls until a terminal status, then returns it', async () => {
  const initialRes = jsonResponse({ id: 'job1', status: 'processing' });
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return calls === 1
      ? jsonResponse({ id: 'job1', status: 'processing' })
      : jsonResponse({ id: 'job1', status: 'completed', data: 'done' });
  }) as typeof fetch;
  try {
    const result = await pollUntilDone(initialRes, {
      statusUrl: () => 'https://example.test/status',
      headers: {},
      intervalMs: 1,
    });
    assert.equal(result.success, true);
    assert.equal(result.output, 'done');
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('pollUntilDone returns agent-error when a status poll itself fails', async () => {
  const initialRes = jsonResponse({ id: 'job1', status: 'processing' });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('server error', { status: 500 })) as typeof fetch;
  try {
    const result = await pollUntilDone(initialRes, {
      statusUrl: () => 'https://example.test/status',
      headers: {},
      intervalMs: 1,
    });
    assert.equal(result.errorType, 'agent-error');
    assert.match(result.errorMessage ?? '', /500 server error/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('pollUntilDone returns a real failure, not a crash, for a terminal failure status', async () => {
  const initialRes = jsonResponse({ id: 'job1', status: 'failed' });
  const result = await pollUntilDone(initialRes, {
    statusUrl: () => 'https://example.test/status',
    headers: {},
  });
  assert.equal(result.success, false);
  assert.equal(result.errorType, 'agent-error');
});

test('sleep resolves immediately on abort instead of waiting out its full interval', async () => {
  const controller = new AbortController();
  const started = Date.now();
  const pending = sleep(5000, controller.signal);
  setTimeout(() => controller.abort(), 20);
  await pending;
  assert.ok(Date.now() - started < 500, 'sleep should resolve shortly after abort, not after the full 5000ms');
});

test('pollUntilDone returns well before a long poll interval elapses when aborted mid-sleep', async () => {
  const initialRes = jsonResponse({ id: 'job1', status: 'processing' });
  const controller = new AbortController();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init?: { signal?: AbortSignal }) => {
    if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    return jsonResponse({ id: 'job1', status: 'processing' });
  }) as typeof fetch;
  setTimeout(() => controller.abort(), 20);
  const started = Date.now();
  try {
    const result = await pollUntilDone(initialRes, {
      statusUrl: () => 'https://example.test/status',
      headers: {},
      intervalMs: 5000,
      signal: controller.signal,
    });
    assert.equal(result.errorType, 'timeout');
    assert.ok(
      Date.now() - started < 500,
      'an aborted poll should not wait out the rest of a long poll interval before returning',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('pollUntilDone reports a timeout, not an agent-error, when the abort signal fired', async () => {
  const initialRes = jsonResponse({ id: 'job1', status: 'processing' });
  const controller = new AbortController();
  controller.abort();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new DOMException('aborted', 'AbortError');
  }) as typeof fetch;
  try {
    const result = await pollUntilDone(initialRes, {
      statusUrl: () => 'https://example.test/status',
      headers: {},
      intervalMs: 1,
      signal: controller.signal,
    });
    assert.equal(result.errorType, 'timeout');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('pollUntilDone keeps polling the creation id when status responses omit it', async () => {
  // Firecrawl's GET /v2/agent/{jobId} returns status and data but no id.
  const initialRes = jsonResponse({ success: true, id: '3c90c3cc-0d44-4b50-8888-8dd25736052a' });
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    urls.push(String(url));
    return urls.length < 3
      ? jsonResponse({ success: true, status: 'processing' })
      : jsonResponse({ success: true, status: 'completed', data: 'Tim Berners-Lee' });
  }) as typeof fetch;
  try {
    const result = await pollUntilDone(initialRes, {
      statusUrl: (id) => `https://example.test/agent/${id}`,
      headers: {},
      intervalMs: 1,
    });
    assert.deepEqual(new Set(urls), new Set(['https://example.test/agent/3c90c3cc-0d44-4b50-8888-8dd25736052a']));
    assert.equal(result.errorType, 'none');
    assert.equal(result.output, 'Tim Berners-Lee');
    assert.equal(result.providerRunId, '3c90c3cc-0d44-4b50-8888-8dd25736052a');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('pollUntilDone records a failed job error', async () => {
  const initialRes = jsonResponse({ id: 'job1', status: 'failed', error: 'credit limit reached' });
  const result = await pollUntilDone(initialRes, { statusUrl: () => 'https://example.test/status', headers: {} });
  assert.equal(result.errorType, 'agent-error');
  assert.equal(result.errorMessage, 'credit limit reached');
});

test('pollUntilDone reports a creation response without an id instead of polling an undefined job', async () => {
  const result = await pollUntilDone(jsonResponse({ success: true }), {
    statusUrl: (id) => `https://example.test/agent/${id}`,
    headers: {},
  });
  assert.equal(result.errorType, 'agent-error');
  assert.equal(result.errorMessage, 'job creation response had no id');
});

test('pollUntilDone retries a rate-limited status poll instead of failing the job', async () => {
  const initialRes = jsonResponse({ success: true, id: 'job1' });
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    if (calls === 1)
      return new Response('{"error":"Rate limit exceeded"}', { status: 429, headers: { 'retry-after': '0' } });
    return jsonResponse({ success: true, status: 'completed', data: 'Tim Berners-Lee' });
  }) as typeof fetch;
  try {
    const result = await pollUntilDone(initialRes, {
      statusUrl: (id) => `https://example.test/agent/${id}`,
      headers: {},
      intervalMs: 1,
    });
    assert.equal(result.errorType, 'none');
    assert.equal(result.output, 'Tim Berners-Lee');
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
