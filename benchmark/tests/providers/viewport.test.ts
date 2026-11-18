import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { NotteClient } from 'notte-sdk';
import { runSingleIteration } from '../../providers/runner.js';
import { notte } from '../../providers/notte.js';
import { SHARED_VIEWPORT, type Provider } from '../../providers/types.js';

const target = { id: 'fixture', url: 'https://example.test', containsText: 'Example' };

// Records the options the shared CDP path passes to puppeteer.connect, against a fake browser.
function recordConnectOptions(t: TestContext): Parameters<typeof puppeteer.connect>[0][] {
  const calls: Parameters<typeof puppeteer.connect>[0][] = [];
  const page = {
    createCDPSession: async () => ({ send: async () => {}, on: () => {} }),
    goto: async () => {},
    evaluate: async () => '<p>Example</p>',
  };
  t.mock.method(puppeteer, 'connect', async (options: Parameters<typeof puppeteer.connect>[0]) => {
    calls.push(options);
    return {
      version: async () => 'fixture',
      newPage: async () => page,
      close: async () => {},
    } as unknown as Awaited<ReturnType<typeof puppeteer.connect>>;
  });
  return calls;
}

function fixtureProvider(overrides: Partial<Provider> = {}): Provider {
  return {
    name: 'fixture',
    envKeys: [],
    setup: async () => ({ browserWSEndpoint: 'wss://example.test', stealthTier: 'full' }),
    ...overrides,
  };
}

test('shared CDP path keeps puppeteer viewport emulation for providers that do not own the viewport', async (t) => {
  const calls = recordConnectOptions(t);
  const result = await runSingleIteration(fixtureProvider(), { stealth: 'full', target });
  assert.equal(result.failed, false);
  assert.equal(calls.length, 1);
  assert.equal('defaultViewport' in calls[0]!, false);
});

test('shared CDP path skips viewport emulation when the provider owns the viewport', async (t) => {
  const calls = recordConnectOptions(t);
  const result = await runSingleIteration(fixtureProvider({ ownsViewport: true }), { stealth: 'full', target });
  assert.equal(result.failed, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.defaultViewport, null);
});

// Guards a puppeteer-core upgrade changing its default: DEFAULT_VIEWPORT is exported at runtime but untyped.
test('SHARED_VIEWPORT matches the puppeteer default viewport emulated for every other provider', async () => {
  const { DEFAULT_VIEWPORT } = (await import('puppeteer-core')) as unknown as {
    DEFAULT_VIEWPORT: { width: number; height: number };
  };
  assert.deepEqual({ ...SHARED_VIEWPORT }, { ...DEFAULT_VIEWPORT });
});

test('notte owns the viewport and requests SHARED_VIEWPORT at session creation on both tiers', async (t) => {
  assert.equal(notte.ownsViewport, true);
  const requested: unknown[] = [];
  t.mock.method(NotteClient.prototype, 'Session', function (options: unknown) {
    requested.push(options);
    return {
      start: async () => {},
      getResponse: () => ({ cdp_url: 'wss://notte.test' }),
      stop: async () => {},
    };
  });
  const prevKey = process.env.NOTTE_API_KEY;
  process.env.NOTTE_API_KEY = 'test-key';
  t.after(() => {
    if (prevKey === undefined) delete process.env.NOTTE_API_KEY;
    else process.env.NOTTE_API_KEY = prevKey;
  });

  await notte.setup({ stealth: 'none', target });
  await notte.setup({ stealth: 'full', target });
  const viewport = { viewport_width: SHARED_VIEWPORT.width, viewport_height: SHARED_VIEWPORT.height };
  assert.deepEqual(requested, [viewport, { ...viewport, proxies: true }]);
});
