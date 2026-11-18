import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserbaseAnswer, stopBrowserbaseRun } from '../../harnesses/browserbase-agents.js';

test('stopBrowserbaseRun calls the documented stop endpoint without putting the key in the URL', async () => {
  const originalFetch = global.fetch;
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  process.env.BROWSERBASE_API_KEY = 'secret-key';
  global.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response('{}', { status: 202 });
  }) as typeof fetch;
  try {
    await stopBrowserbaseRun('run/with spaces');
    assert.equal(capturedUrl, 'https://api.browserbase.com/v1/agents/runs/run%2Fwith%20spaces/stop');
    assert.equal(capturedInit?.method, 'POST');
    assert.deepEqual(capturedInit?.headers, { 'X-BB-API-Key': 'secret-key' });
    assert.doesNotMatch(capturedUrl, /secret-key/);
  } finally {
    global.fetch = originalFetch;
    delete process.env.BROWSERBASE_API_KEY;
  }
});

test('stopBrowserbaseRun treats an already-terminal conflict as safely stopped', async () => {
  const originalFetch = global.fetch;
  global.fetch = (async () => new Response('{}', { status: 409 })) as typeof fetch;
  try {
    await assert.doesNotReject(() => stopBrowserbaseRun('finished-run'));
  } finally {
    global.fetch = originalFetch;
  }
});

test('browserbaseAnswer takes the summary from the default result object', () => {
  // The default result schema as returned by the 2026-11-18 smoke run.
  const result = {
    summary: "Wikipedia's 'Web browser' article says Sir Tim Berners-Lee created the first web browser.",
    stepsTaken: 4,
    taskDuration: 12479,
  };
  assert.equal(browserbaseAnswer(result), result.summary);
});

test('browserbaseAnswer keeps a string result and a non-default object whole', () => {
  assert.equal(browserbaseAnswer('Tim Berners-Lee'), 'Tim Berners-Lee');
  assert.equal(browserbaseAnswer({ inventor: 'Tim Berners-Lee' }), JSON.stringify({ inventor: 'Tim Berners-Lee' }));
  assert.equal(browserbaseAnswer(undefined), undefined);
});
