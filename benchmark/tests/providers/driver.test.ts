// Tests the Driver adapter's session create, start-up polling and teardown against a stubbed fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRateLimitError, rateLimitClock } from '../../providers/_shared.js';
import { driver, driverClock } from '../../providers/driver.js';
import type { StealthTier } from '../../providers/types.js';

const TARGET = { id: 'fixture', url: 'https://example.test', containsText: 'Example' };
const SESSION_URL = 'https://api.driver.dev/v1/browser/session';
const CDP_URL = 'wss://sessions.driver.dev/v1/session/abc/devtools/browser/uuid';

interface Call {
  url: string;
  method: string;
  body?: Record<string, unknown>;
  auth?: string;
  hasSignal: boolean;
}

// Answers each fetch with the next queued response and records what was asked for.
async function withFetch<T>(responses: Response[], run: (calls: Call[]) => Promise<T>): Promise<T> {
  const calls: Call[] = [];
  const originalFetch = globalThis.fetch;
  const originalSleep = driverClock.sleep;
  const originalRateLimitSleep = rateLimitClock.sleep;
  const originalKey = process.env.DRIVER_API_KEY;
  process.env.DRIVER_API_KEY = 'test-key';
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      auth: (init?.headers as Record<string, string> | undefined)?.Authorization,
      hasSignal: init?.signal instanceof AbortSignal,
    });
    const next = responses.shift();
    if (!next) throw new Error('unexpected fetch');
    return next;
  }) as typeof fetch;
  driverClock.sleep = async () => {};
  rateLimitClock.sleep = async () => {};
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
    driverClock.sleep = originalSleep;
    rateLimitClock.sleep = originalRateLimitSleep;
    if (originalKey === undefined) delete process.env.DRIVER_API_KEY;
    else process.env.DRIVER_API_KEY = originalKey;
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const active = { sessionId: 'abc', status: 'active', cdpUrl: CDP_URL };

for (const [stealth, expected] of [
  ['none', { type: 'hosted' }],
  ['full', { type: 'hosted_stealth', captchaSolver: true }],
] as [StealthTier, object][]) {
  test(`stealth=${stealth} asks for a ${(expected as { type: string }).type} session with a duration cap`, async (t) => {
    // The expected body has no country, so a DRIVER_COUNTRY exported in the shell must not leak in.
    const originalCountry = process.env.DRIVER_COUNTRY;
    delete process.env.DRIVER_COUNTRY;
    t.after(() => {
      if (originalCountry !== undefined) process.env.DRIVER_COUNTRY = originalCountry;
    });
    await withFetch([json(active)], async (calls) => {
      const session = await driver.setup({ stealth, target: TARGET });
      assert.equal(session.browserWSEndpoint, CDP_URL);
      assert.equal(session.sessionId, 'abc');
      assert.equal(session.stealthTier, stealth);
      assert.equal(calls[0].url, SESSION_URL);
      assert.equal(calls[0].method, 'POST');
      assert.equal(calls[0].auth, 'Bearer test-key');
      assert.deepEqual(calls[0].body, { ...expected, duration: 1_200 });
    });
  });
}

test('neither tier requests the consumer_distributed (people-devices) session type', async () => {
  for (const stealth of ['none', 'full'] as StealthTier[]) {
    await withFetch([json(active)], async (calls) => {
      await driver.setup({ stealth, target: TARGET });
      assert.match(String(calls[0].body?.type), /^hosted/);
    });
  }
});

test('a 429 with a non-JSON body keeps its status, so the shared retry recognizes it', async () => {
  await withFetch([new Response('<html>429 Too Many Requests</html>', { status: 429 })], async () => {
    await assert.rejects(
      () => driver.setup({ stealth: 'none', target: TARGET }),
      (err: unknown) => isRateLimitError(err) && /driver request failed: 429/.test(String(err)),
    );
  });
});

test('a create without a sessionId fails instead of returning an unusable session', async () => {
  await withFetch([json({ status: 'active', cdpUrl: CDP_URL })], async () => {
    await assert.rejects(
      () => driver.setup({ stealth: 'none', target: TARGET }),
      /Driver session create returned no sessionId/,
    );
  });
});

test('a starting session is polled until its cdpUrl appears', async () => {
  await withFetch(
    [
      json({ sessionId: 'abc', status: 'starting', cdpUrl: null }),
      json({ sessionId: 'abc', status: 'starting', cdpUrl: null }),
      json(active),
    ],
    async (calls) => {
      const session = await driver.setup({ stealth: 'none', target: TARGET });
      assert.equal(session.browserWSEndpoint, CDP_URL);
      assert.equal(calls.length, 3);
      assert.equal(calls[1].url, `${SESSION_URL}?sessionId=abc`);
      assert.equal(calls[1].method, 'GET');
    },
  );
});

test('a session that ends without a cdpUrl is stopped before setup fails', async () => {
  await withFetch(
    [json({ sessionId: 'abc', status: 'error', cdpUrl: null }), json({ success: true })],
    async (calls) => {
      await assert.rejects(
        () => driver.setup({ stealth: 'full', target: TARGET }),
        /Driver session abc has no cdpUrl \(status error\)/,
      );
      assert.equal(calls[1].method, 'DELETE');
      assert.equal(calls[1].url, `${SESSION_URL}?sessionId=abc`);
    },
  );
});

test('a failed start-up poll stops the session before setup fails', async () => {
  await withFetch(
    [
      json({ sessionId: 'abc', status: 'starting', cdpUrl: null }),
      new Response('upstream unavailable', { status: 503 }),
      json({ success: true }),
    ],
    async (calls) => {
      await assert.rejects(() => driver.setup({ stealth: 'none', target: TARGET }), /driver request failed: 503/);
      assert.equal(calls[2].method, 'DELETE');
      assert.equal(calls[2].url, `${SESSION_URL}?sessionId=abc`);
    },
  );
});

test('the create, every poll and the failed-start cleanup each carry an abort signal', async () => {
  await withFetch(
    [
      json({ sessionId: 'abc', status: 'starting', cdpUrl: null }),
      json({ sessionId: 'abc', status: 'error', cdpUrl: null }),
      json({ success: true }),
    ],
    async (calls) => {
      await assert.rejects(() => driver.setup({ stealth: 'none', target: TARGET }), /has no cdpUrl/);
      assert.deepEqual(
        calls.map((c) => [c.method, c.hasSignal]),
        [
          ['POST', true],
          ['GET', true],
          ['DELETE', true],
        ],
      );
    },
  );
});

test('a rate-limited cleanup after a failed start is retried', async () => {
  await withFetch(
    [
      json({ sessionId: 'abc', status: 'error', cdpUrl: null }),
      new Response('slow down', { status: 429 }),
      json({ success: true }),
    ],
    async (calls) => {
      await assert.rejects(() => driver.setup({ stealth: 'none', target: TARGET }), /has no cdpUrl/);
      assert.deepEqual(
        calls.slice(1).map((c) => c.method),
        ['DELETE', 'DELETE'],
      );
    },
  );
});

test('a cleanup that still fails is logged and the start-up error is the one thrown', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  await withFetch(
    [json({ sessionId: 'abc', status: 'error', cdpUrl: null }), new Response('gone', { status: 500 })],
    async () => {
      await assert.rejects(() => driver.setup({ stealth: 'none', target: TARGET }), /has no cdpUrl \(status error\)/);
      assert.equal(logged.mock.callCount(), 1);
      assert.match(String(logged.mock.calls[0].arguments[0]), /failed to stop session abc/);
    },
  );
});

test('DRIVER_COUNTRY is sent as an uppercase country and left out when unset', async () => {
  const original = process.env.DRIVER_COUNTRY;
  try {
    process.env.DRIVER_COUNTRY = 'nl';
    await withFetch([json(active)], async (calls) => {
      await driver.setup({ stealth: 'none', target: TARGET });
      assert.equal(calls[0].body?.country, 'NL');
      assert.equal(driver.providerRegion?.(), 'nl');
    });
    delete process.env.DRIVER_COUNTRY;
    await withFetch([json(active)], async (calls) => {
      await driver.setup({ stealth: 'none', target: TARGET });
      assert.equal('country' in (calls[0].body ?? {}), false);
    });
  } finally {
    if (original === undefined) delete process.env.DRIVER_COUNTRY;
    else process.env.DRIVER_COUNTRY = original;
  }
});

test('teardown stops the session by id', async () => {
  await withFetch([json({ success: true })], async (calls) => {
    await driver.teardown!({ browserWSEndpoint: CDP_URL, stealthTier: 'none', sessionId: 'a b' });
    assert.equal(calls[0].method, 'DELETE');
    assert.equal(calls[0].url, `${SESSION_URL}?sessionId=a%20b`);
  });
});
