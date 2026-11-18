// Tests the Steel adapter's session create: a non-JSON 429 must stay recognizable to the shared retry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRateLimitError } from '../../providers/_shared.js';
import { steel } from '../../providers/steel.js';

const TARGET = { id: 'fixture', url: 'https://example.test', containsText: 'Example' };

async function setupWith(response: Response) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => response) as typeof fetch;
  try {
    return await steel.setup({ stealth: 'none', target: TARGET });
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('a 429 with a non-JSON body keeps its status, so the shared retry recognizes it', async () => {
  await assert.rejects(
    () => setupWith(new Response('<html>429 Too Many Requests</html>', { status: 429 })),
    (err: unknown) => isRateLimitError(err) && /steel request failed: 429/.test(String(err)),
  );
});

test('a successful create without an id or websocketUrl fails instead of returning an unusable session', async () => {
  await assert.rejects(
    () => setupWith(new Response(JSON.stringify({ id: 'abc' }), { status: 201 })),
    /Steel session create returned no id or websocketUrl/,
  );
});

test('a successful create returns the session endpoint and id', async () => {
  const session = await setupWith(
    new Response(JSON.stringify({ id: 'abc', websocketUrl: 'wss://connect.steel.dev/abc' }), { status: 201 }),
  );
  assert.equal(session.browserWSEndpoint, 'wss://connect.steel.dev/abc');
  assert.equal(session.sessionId, 'abc');
});
