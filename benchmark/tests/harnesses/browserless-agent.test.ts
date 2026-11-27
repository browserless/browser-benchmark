// Tests browserless-agent.ts's Agent Run API handling with a scripted fetch, no live connection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BROWSER_SETUP_ALLOWANCE_S,
  runBrowserlessAgentTask,
  stopBrowserlessRun,
  type FetchImpl,
} from '../../harnesses/browserless-agent.js';
import type { Task } from '../../../shared/results-schema.js';

const TASK: Task = {
  id: 'test-task',
  description: 'Find the price of the featured item',
  startingUrl: 'https://example.test/shop',
  shape: 'read',
};

const FAST = { intervalMs: 1, timeoutMs: 60_000 };

interface Call {
  url: string;
  init?: RequestInit;
}

// Answers the creation POST, then each GET with the next scripted run, and records every request.
function scriptedFetch(polls: unknown[], created: unknown = { id: 'run_1', status: 'pending' }) {
  const calls: Call[] = [];
  let poll = 0;
  const fetchImpl: FetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (init?.method === 'POST') return new Response(JSON.stringify(created), { status: 200 });
    if (init?.method === 'DELETE') return new Response(JSON.stringify({ status: 'stopped' }), { status: 200 });
    const body = polls[Math.min(poll, polls.length - 1)];
    poll++;
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { fetchImpl, calls };
}

function withEnv(values: Record<string, string>, run: () => Promise<void>): Promise<void> {
  const original = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  return run().finally(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('runBrowserlessAgentTask: starts a run on the configured fleet over HTTPS with the task and starting URL', () =>
  withEnv(
    { BROWSERLESS_WS_ENDPOINT: 'wss://production-ams.browserless.io/', BROWSERLESS_API_KEY: 'test-token' },
    async () => {
      const { fetchImpl, calls } = scriptedFetch([{ id: 'run_1', status: 'succeeded', data: { answer: 'x' } }]);
      await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
      assert.equal(calls[0].url, 'https://production-ams.browserless.io/agent/run?token=test-token');
      assert.equal(calls[0].init?.method, 'POST');
      const body = JSON.parse(String(calls[0].init?.body));
      assert.deepEqual(Object.keys(body), ['query']);
      assert.match(body.query, /Find the price of the featured item/);
      assert.match(body.query, /https:\/\/example\.test\/shop/);
      assert.equal(calls[1].url, 'https://production-ams.browserless.io/agent/run/run_1?token=test-token');
    },
  ));

test('runBrowserlessAgentTask: polls to a succeeded run and hands its answer to the judge', async () => {
  const { fetchImpl } = scriptedFetch([
    { id: 'run_1', status: 'running', actions: [{}] },
    { id: 'run_1', status: 'succeeded', data: { answer: 'Tim Berners-Lee' }, actions: [{}, {}, {}] },
  ]);
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
  assert.equal(result.success, true);
  assert.equal(result.errorType, 'none');
  assert.equal(result.output, 'Tim Berners-Lee');
  assert.equal(result.stepsTaken, 3);
  assert.equal(result.providerRunId, 'run_1');
  assert.ok(result.browserSessionCostUsd !== undefined);
  // Browser time is Browserless's whole charge, so it is also the task's total.
  assert.equal(result.providerTotalCostUsd, result.browserSessionCostUsd);
});

test('runBrowserlessAgentTask: a failed run reports agent-error with the run error', async () => {
  const { fetchImpl } = scriptedFetch([{ id: 'run_1', status: 'failed', error: 'page unreachable', data: null }]);
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
  assert.equal(result.success, false);
  assert.equal(result.errorType, 'agent-error');
  assert.equal(result.errorMessage, 'page unreachable');
  assert.equal(result.output, undefined);
});

test('runBrowserlessAgentTask: a timed_out run reports a timeout', async () => {
  const { fetchImpl } = scriptedFetch([{ id: 'run_1', status: 'timed_out', error: null }]);
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
  assert.equal(result.errorType, 'timeout');
  assert.equal(result.errorMessage, 'run ended with status timed_out');
});

test('runBrowserlessAgentTask: a non-default result shape is kept whole as the output', async () => {
  const { fetchImpl } = scriptedFetch([{ id: 'run_1', status: 'succeeded', data: { price: 42 } }]);
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
  assert.equal(result.output, JSON.stringify({ price: 42 }));
});

test('runBrowserlessAgentTask: a rejected creation reports the status and body', async () => {
  const fetchImpl: FetchImpl = async () => new Response('query too short', { status: 400 });
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
  assert.equal(result.errorType, 'agent-error');
  assert.equal(result.errorMessage, 'run creation failed: 400 query too short');
});

test('runBrowserlessAgentTask: a run still active at the poll deadline is cancelled and reported as a timeout', async () => {
  const { fetchImpl, calls } = scriptedFetch([{ id: 'run_1', status: 'running' }]);
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, { intervalMs: 1, timeoutMs: 5 });
  assert.equal(result.errorType, 'timeout');
  assert.equal(calls.at(-1)?.init?.method, 'DELETE');
  assert.match(calls.at(-1)!.url, /\/agent\/run\/run_1\?token=/);
});

test('runBrowserlessAgentTask: an abort cancels the provider run before reporting a timeout', async () => {
  const controller = new AbortController();
  const calls: Call[] = [];
  const fetchImpl: FetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'run_1', status: 'pending' }));
    if (init?.method === 'DELETE') return new Response(JSON.stringify({ status: 'stopped' }));
    controller.abort();
    throw new DOMException('aborted', 'AbortError');
  };
  const result = await runBrowserlessAgentTask(TASK, controller.signal, fetchImpl, FAST);
  assert.equal(result.errorType, 'timeout');
  assert.ok(calls.some(({ init }) => init?.method === 'DELETE'));
});

test('stopBrowserlessRun treats an already-finished run as safely stopped', async () => {
  const fetchImpl: FetchImpl = async () => new Response('{}', { status: 409 });
  await assert.doesNotReject(() => stopBrowserlessRun('run_1', fetchImpl));
});

test('runBrowserlessAgentTask: a failed status poll cancels the still-active run', async () => {
  const calls: Call[] = [];
  const fetchImpl: FetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'run_1', status: 'pending' }));
    if (init?.method === 'DELETE') return new Response(JSON.stringify({ status: 'stopped' }));
    return new Response('upstream unavailable', { status: 503 });
  };
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
  assert.equal(result.errorType, 'agent-error');
  assert.equal(result.errorMessage, 'status poll failed: 503 upstream unavailable');
  assert.equal(calls.at(-1)?.init?.method, 'DELETE');
});

test('runBrowserlessAgentTask: a poll that throws cancels the still-active run instead of escaping', async () => {
  const calls: Call[] = [];
  const fetchImpl: FetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'run_1', status: 'pending' }));
    if (init?.method === 'DELETE') return new Response(JSON.stringify({ status: 'stopped' }));
    throw new TypeError('fetch failed');
  };
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
  assert.equal(result.errorType, 'agent-error');
  assert.equal(result.errorMessage, 'fetch failed');
  assert.equal(calls.at(-1)?.init?.method, 'DELETE');
});

test('runBrowserlessAgentTask: a run that cannot be cancelled is reported as a timeout so no further trial starts', async () => {
  const fetchImpl: FetchImpl = async (_url, init) => {
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'run_1', status: 'pending' }));
    if (init?.method === 'DELETE') return new Response('{}', { status: 500 });
    return new Response(JSON.stringify({ id: 'run_1', status: 'running' }));
  };
  const deadline = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, { intervalMs: 1, timeoutMs: 5 });
  assert.equal(deadline.errorType, 'timeout');
  assert.match(deadline.errorMessage!, /Browserless agent stop failed: 500, so the run may still be active/);

  const pollFails: FetchImpl = async (url, init) =>
    init?.method === 'GET' || init?.method === undefined
      ? new Response('upstream unavailable', { status: 503 })
      : fetchImpl(url, init);
  const poll = await runBrowserlessAgentTask(TASK, undefined, pollFails, FAST);
  assert.equal(poll.errorType, 'timeout');
  assert.match(poll.errorMessage!, /^status poll failed: 503 upstream unavailable; .*may still be active$/);
});

test('runBrowserlessAgentTask: an accepted run whose ID cannot be read is reported as a timeout', async () => {
  const unreadable: FetchImpl = async () => new Response('not json', { status: 200 });
  const noId: FetchImpl = async () => new Response(JSON.stringify({ status: 'pending' }), { status: 200 });
  for (const fetchImpl of [unreadable, noId]) {
    const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
    assert.equal(result.errorType, 'timeout');
    assert.equal(result.errorMessage, 'run was created but its ID could not be read, so the run may still be active');
  }
});

test('runBrowserlessAgentTask: an abandoned run is priced after its cancel request', async () => {
  const fetchImpl: FetchImpl = async (_url, init) => {
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'run_1', status: 'pending' }));
    if (init?.method === 'DELETE') {
      // A slow cancel: the reported cost must cover this time too.
      await new Promise((resolve) => setTimeout(resolve, 30));
      return new Response(JSON.stringify({ status: 'stopped' }));
    }
    return new Response('upstream unavailable', { status: 503 });
  };
  const realNow = Date.now;
  let offsetMs = 0;
  Date.now = () => realNow() + offsetMs;
  try {
    const original = fetchImpl;
    const shifted: FetchImpl = async (url, init) => {
      // Each request after creation jumps the clock past a 30-second billing unit.
      if (init?.method !== 'POST') offsetMs += 31_000;
      return original(url, init);
    };
    const result = await runBrowserlessAgentTask(TASK, undefined, shifted, FAST);
    const { computeBrowserSessionCostUsd } = await import('../../harnesses/session-cost.js');
    assert.equal(
      result.browserSessionCostUsd,
      computeBrowserSessionCostUsd('browserless', result.executionTimeS + BROWSER_SETUP_ALLOWANCE_S),
    );
  } finally {
    Date.now = realNow;
  }
});

test('runBrowserlessAgentTask: a cancel that fails with an empty error is still treated as a failed cancel', async () => {
  const fetchImpl: FetchImpl = async (_url, init) => {
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'run_1', status: 'pending' }));
    if (init?.method === 'DELETE') throw new Error();
    return new Response('upstream unavailable', { status: 503 });
  };
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
  assert.equal(result.errorType, 'timeout');
  assert.match(result.errorMessage!, /may still be active$/);
});

test('runBrowserlessAgentTask: a rate-limited create and poll are retried instead of failing the task', async () => {
  const calls: Call[] = [];
  let posts = 0;
  let polls = 0;
  const limited = () =>
    new Response('<h1>429 Too Many Requests</h1>', { status: 429, headers: { 'retry-after': '0' } });
  const fetchImpl: FetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (init?.method === 'POST')
      return ++posts === 1 ? limited() : new Response(JSON.stringify({ id: 'run_1', status: 'pending' }));
    if (init?.method === 'DELETE') return new Response(JSON.stringify({ status: 'stopped' }));
    return ++polls === 1
      ? limited()
      : new Response(JSON.stringify({ id: 'run_1', status: 'succeeded', data: { answer: 'Tim Berners-Lee' } }));
  };
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
  assert.equal(result.errorType, 'none');
  assert.equal(result.output, 'Tim Berners-Lee');
  assert.equal(posts, 2);
  assert.ok(!calls.some(({ init }) => init?.method === 'DELETE'));
});

test('runBrowserlessAgentTask: a rate-limited cancel is retried before the run is called uncancellable', async () => {
  let deletes = 0;
  const fetchImpl: FetchImpl = async (_url, init) => {
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'run_1', status: 'pending' }));
    if (init?.method === 'DELETE') {
      return ++deletes === 1
        ? new Response('slow down', { status: 429, headers: { 'retry-after': '0' } })
        : new Response(JSON.stringify({ status: 'stopped' }));
    }
    return new Response(JSON.stringify({ id: 'run_1', status: 'running' }));
  };
  const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, { intervalMs: 1, timeoutMs: 5 });
  assert.equal(result.errorType, 'timeout');
  assert.equal(result.errorMessage, undefined);
  assert.equal(deletes, 2);
});

test('stopBrowserlessRun: a cancel rate-limited to the end still settles inside the runner grace period', async () => {
  // run-agentic.ts records a bare timeout 3 seconds after abort; the cancel has to settle before that.
  let deletes = 0;
  const fetchImpl: FetchImpl = async () => {
    deletes++;
    return new Response('slow down', { status: 429, headers: { 'retry-after': '3600' } });
  };
  const started = Date.now();
  await assert.rejects(stopBrowserlessRun('run_1', fetchImpl), /Browserless agent stop failed: 429/);
  assert.equal(deletes, 3);
  assert.ok(Date.now() - started < 3_000, `cancel took ${Date.now() - started}ms`);
});

test('runBrowserlessAgentTask: a rate-limited create counts toward execution time but not the billed session', async () => {
  const realNow = Date.now;
  let offsetMs = 0;
  Date.now = () => realNow() + offsetMs;
  let posts = 0;
  const fetchImpl: FetchImpl = async (_url, init) => {
    if (init?.method === 'POST') {
      if (++posts === 1) {
        // The refused create costs 30 seconds of waiting before Browserless accepts the run.
        offsetMs += 30_000;
        return new Response('slow down', { status: 429, headers: { 'retry-after': '0' } });
      }
      return new Response(JSON.stringify({ id: 'run_1', status: 'pending' }));
    }
    offsetMs += 5_000;
    return new Response(JSON.stringify({ id: 'run_1', status: 'succeeded', data: { answer: 'x' } }));
  };
  try {
    const result = await runBrowserlessAgentTask(TASK, undefined, fetchImpl, FAST);
    const { computeBrowserSessionCostUsd } = await import('../../harnesses/session-cost.js');
    assert.ok(result.executionTimeS >= 35, `executionTimeS ${result.executionTimeS}`);
    // About 5 seconds of accepted run plus the setup allowance: two 30-second units, not the three that 35 seconds
    // of waiting and running would cost.
    assert.equal(
      result.browserSessionCostUsd,
      computeBrowserSessionCostUsd('browserless', 5 + BROWSER_SETUP_ALLOWANCE_S),
    );
    assert.notEqual(
      result.browserSessionCostUsd,
      computeBrowserSessionCostUsd('browserless', result.executionTimeS + BROWSER_SETUP_ALLOWANCE_S),
    );
  } finally {
    Date.now = realNow;
  }
});
