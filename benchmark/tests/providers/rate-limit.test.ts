// Tests that runSingleIteration gives every provider the same rate-limit retry on create, connect and teardown.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { rateLimitClock } from '../../providers/_shared.js';
import { runSingleIteration } from '../../providers/runner.js';
import type { Provider } from '../../providers/types.js';

const TARGET = { id: 'fixture', url: 'https://example.test', containsText: 'Example' };

function mockBrowser(t: TestContext, connect: () => void = () => {}, navigationStatus?: number) {
  const page = {
    createCDPSession: async () => ({ send: async () => {}, on: () => {} }),
    goto: async () =>
      navigationStatus === undefined
        ? undefined
        : { status: () => navigationStatus, url: () => 'https://example.test/rate-limited' },
    evaluate: async () => '<p>Example</p>',
    url: () => 'https://example.test/rate-limited',
    title: async () => 'Too Many Requests',
  };
  return t.mock.method(puppeteer, 'connect', async () => {
    connect();
    return {
      version: async () => 'fixture',
      pages: async () => [],
      newPage: async () => page,
      close: async () => {},
    } as unknown as Awaited<ReturnType<typeof puppeteer.connect>>;
  });
}

function provider(overrides: Partial<Provider> = {}): Provider {
  return {
    name: 'fixture',
    envKeys: [],
    setup: async () => ({ browserWSEndpoint: 'wss://example.test', stealthTier: 'none' }),
    ...overrides,
  };
}

test('a 429 on session creation is retried and the iteration succeeds', async (t) => {
  const sleep = t.mock.method(rateLimitClock, 'sleep', async () => {});
  mockBrowser(t);
  let creates = 0;
  const result = await runSingleIteration(
    provider({
      setup: async () => {
        if (++creates === 1) throw new Error('fixture request failed: 429 slow down');
        return { browserWSEndpoint: 'wss://example.test', stealthTier: 'none' };
      },
    }),
    { stealth: 'none', target: TARGET },
  );
  assert.equal(result.failed, false);
  assert.equal(creates, 2);
  assert.equal(sleep.mock.callCount(), 1);
});

test('a 429 on connect is retried the same way, for providers whose session starts on connect', async (t) => {
  const sleep = t.mock.method(rateLimitClock, 'sleep', async () => {});
  let connects = 0;
  mockBrowser(t, () => {
    if (++connects === 1) throw new Error('Unexpected server response: 429');
  });
  const result = await runSingleIteration(provider(), { stealth: 'none', target: TARGET });
  assert.equal(result.failed, false);
  assert.equal(connects, 2);
  assert.equal(sleep.mock.callCount(), 1);
});

test('a connect error that is not a rate limit fails without retrying', async (t) => {
  const sleep = t.mock.method(rateLimitClock, 'sleep', async () => {});
  let connects = 0;
  mockBrowser(t, () => {
    connects++;
    throw new Error("Unexpected server response: 401 — you've reached the units usage limit");
  });
  const result = await runSingleIteration(provider(), { stealth: 'none', target: TARGET });
  assert.equal(result.failed, true);
  assert.equal(connects, 1);
  assert.equal(sleep.mock.callCount(), 0);
});

test('a 429 on teardown is retried so the session does not keep billing', async (t) => {
  t.mock.method(rateLimitClock, 'sleep', async () => {});
  mockBrowser(t);
  let teardowns = 0;
  const result = await runSingleIteration(
    provider({
      teardown: async () => {
        if (++teardowns === 1) throw Object.assign(new Error('too many'), { status: 429 });
      },
    }),
    { stealth: 'none', target: TARGET },
  );
  assert.equal(result.failed, false);
  assert.equal(teardowns, 2);
});

test('a target HTTP 429 is an infrastructure failure, not a content block', async (t) => {
  mockBrowser(t, () => {}, 429);
  const result = await runSingleIteration(provider(), { stealth: 'none', target: TARGET });
  assert.equal(result.failed, true);
  assert.equal(result.blocked, false);
  assert.match(result.errorMessage!, /target navigation returned HTTP 429/);
  assert.match(result.errorMessage!, /final URL https:\/\/example\.test\/rate-limited/);
  assert.match(result.errorMessage!, /title "Too Many Requests"/);
});
