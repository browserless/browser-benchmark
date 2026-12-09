import { test } from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { runSingleIteration } from '../../providers/runner.js';

test('shared CDP cleanup failure does not change verified content and still runs provider teardown', async (t) => {
  const calls: string[] = [];
  const page = {
    createCDPSession: async () => ({ send: async () => {}, on: () => {} }),
    goto: async () => {},
    evaluate: async () => '<p>Example</p>',
    close: async () => {
      calls.push('page.close');
      throw new Error('cleanup failed');
    },
  };
  t.mock.method(
    puppeteer,
    'connect',
    async () =>
      ({
        version: async () => 'fixture',
        pages: async () => [],
        newPage: async () => page,
        close: async () => {
          calls.push('browser.close');
          await page.close();
        },
      }) as unknown as Awaited<ReturnType<typeof puppeteer.connect>>,
  );
  t.mock.method(console, 'error', () => {});
  const result = await runSingleIteration(
    {
      name: 'fixture',
      envKeys: [],
      setup: async () => ({ browserWSEndpoint: 'wss://example.test', stealthTier: 'full' }),
      teardown: async () => {
        calls.push('teardown');
      },
    },
    { stealth: 'full', target: { id: 'fixture', url: 'https://example.test', containsText: 'Example' } },
  );
  assert.equal(result.failed, false);
  assert.equal(result.blocked, false);
  assert.equal(result.errorMessage, undefined);
  assert.deepEqual(calls, ['browser.close', 'page.close', 'teardown']);
});
