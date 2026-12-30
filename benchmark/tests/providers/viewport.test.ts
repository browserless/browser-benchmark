import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { NotteClient } from 'notte-sdk';
import { runSingleIteration } from '../../providers/runner.js';
import { notte } from '../../providers/notte.js';
import type { Provider } from '../../providers/types.js';

const target = { id: 'fixture', url: 'https://example.test', containsText: 'Example' };

function fakePage(name: string, visited: string[]) {
  return {
    createCDPSession: async () => ({ send: async () => {}, on: () => {} }),
    goto: async () => {
      visited.push(name);
    },
    evaluate: async () => '<p>Example</p>',
  };
}

// Records what the shared CDP path asks of puppeteer, against a fake browser whose session opened `openTabs`.
function fakeBrowser(t: TestContext, openTabs: number) {
  const connectOptions: Parameters<typeof puppeteer.connect>[0][] = [];
  const visited: string[] = [];
  let newPages = 0;
  const existing = Array.from({ length: openTabs }, (_, i) => fakePage(`existing-${i}`, visited));
  t.mock.method(puppeteer, 'connect', async (options: Parameters<typeof puppeteer.connect>[0]) => {
    connectOptions.push(options);
    return {
      version: async () => 'fixture',
      pages: async () => existing,
      newPage: async () => {
        newPages++;
        return fakePage('new', visited);
      },
      close: async () => {},
    } as unknown as Awaited<ReturnType<typeof puppeteer.connect>>;
  });
  return { connectOptions, visited, newPages: () => newPages };
}

const fixtureProvider: Provider = {
  name: 'fixture',
  envKeys: [],
  setup: async () => ({ browserWSEndpoint: 'wss://example.test', stealthTier: 'full' }),
};

test('shared CDP path leaves setup overhead the provider reports out of its timings', async (t) => {
  fakeBrowser(t, 1);
  // A controlled clock: setup takes 300ms, 200ms of it overhead, and nothing else advances time.
  let clock = 1_000_000;
  t.mock.method(Date, 'now', () => clock);
  const slowSetup: Provider = {
    ...fixtureProvider,
    setup: async () => {
      clock += 300;
      return { browserWSEndpoint: 'wss://example.test', stealthTier: 'none', setupOverheadMs: 200 };
    },
  };
  const result = await runSingleIteration(slowSetup, { stealth: 'none', target });
  assert.equal(result.failed, false);
  assert.equal(result.sessionReadyMs, 100);
  assert.equal(result.fullRoundTripMs, 100);
});

test('shared CDP path keeps the provider window size instead of emulating a viewport', async (t) => {
  const { connectOptions } = fakeBrowser(t, 1);
  const result = await runSingleIteration(fixtureProvider, { stealth: 'full', target });
  assert.equal(result.failed, false);
  assert.equal(connectOptions.length, 1);
  assert.equal(connectOptions[0]!.defaultViewport, null);
});

test('shared CDP path navigates in the session first tab rather than opening a new one', async (t) => {
  const browser = fakeBrowser(t, 2);
  const result = await runSingleIteration(fixtureProvider, { stealth: 'full', target });
  assert.equal(result.failed, false);
  assert.deepEqual(browser.visited, ['existing-0']);
  assert.equal(browser.newPages(), 0);
});

test('shared CDP path opens a tab when the session has none', async (t) => {
  const browser = fakeBrowser(t, 0);
  const result = await runSingleIteration(fixtureProvider, { stealth: 'full', target });
  assert.equal(result.failed, false);
  assert.deepEqual(browser.visited, ['new']);
  assert.equal(browser.newPages(), 1);
});

test('notte turns its default proxy and CAPTCHA solver off for none and on for full', async (t) => {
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
  assert.deepEqual(requested, [
    { proxies: false, solve_captchas: false },
    { proxies: true, solve_captchas: true },
  ]);
});

test('notte forwards chrome_args only when the capability probe supplies launch args', async (t) => {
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

  await notte.setup({
    stealth: 'none',
    target,
    launchArgs: ['--window-size=1366,768', '--force-device-scale-factor=2'],
  });
  assert.deepEqual(requested, [
    {
      proxies: false,
      solve_captchas: false,
      chrome_args: ['--window-size=1366,768', '--force-device-scale-factor=2'],
    },
  ]);
});
