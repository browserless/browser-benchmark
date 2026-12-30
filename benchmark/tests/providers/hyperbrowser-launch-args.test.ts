// Tests that Hyperbrowser forwards browserArgs only for the opt-in capability probe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hyperbrowser } from '../../providers/hyperbrowser.js';

const TARGET = { id: 'fixture', url: 'https://example.test', containsText: 'Example' };
const sessionsUrl = new URL('../../../node_modules/@hyperbrowser/sdk/dist/services/sessions.js', import.meta.url);
const { SessionsService } = (await import(sessionsUrl.href)) as {
  SessionsService: { prototype: { create: (params?: unknown) => Promise<unknown> } };
};

test('hyperbrowser default create omits browserArgs and the probe path forwards them', async (t) => {
  const requested: unknown[] = [];
  t.mock.method(SessionsService.prototype, 'create', async (params?: unknown) => {
    requested.push(params ?? {});
    return { id: 'sess', wsEndpoint: 'wss://hyperbrowser.test' };
  });
  const prevKey = process.env.HYPERBROWSER_API_KEY;
  process.env.HYPERBROWSER_API_KEY = 'test-key';
  t.after(() => {
    if (prevKey === undefined) delete process.env.HYPERBROWSER_API_KEY;
    else process.env.HYPERBROWSER_API_KEY = prevKey;
  });

  await hyperbrowser.setup({ stealth: 'none', target: TARGET });
  await hyperbrowser.setup({
    stealth: 'none',
    target: TARGET,
    launchArgs: ['--window-size=1366,768', '--force-device-scale-factor=2'],
  });
  assert.deepEqual(requested, [{}, { browserArgs: ['--window-size=1366,768', '--force-device-scale-factor=2'] }]);
});
