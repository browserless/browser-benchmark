// Tests the Browser Use Cloud adapter's session create: the `none` tier turns CAPTCHA solving off over CDP.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { browserusecloud } from '../../providers/browserusecloud.js';
import type { StealthTier } from '../../providers/types.js';

const TARGET = { id: 'fixture', url: 'https://example.test', containsText: 'Example' };
const CDP_URL = 'wss://cdp.browser-use.test/abc';

// Stands in for the global WebSocket: answers the solver switch like Browser Use's browser endpoint.
class FakeCdpSocket extends EventTarget {
  static sockets: FakeCdpSocket[] = [];
  static connectEvent: 'open' | 'error' = 'open';
  static reply: (msg: { id: number }) => unknown = (msg) => ({ id: msg.id, result: { enabled: false } });
  sent: { id: number; method: string; params?: unknown; sessionId?: string }[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
    FakeCdpSocket.sockets.push(this);
    const event = FakeCdpSocket.connectEvent;
    queueMicrotask(() => this.dispatchEvent(new Event(event)));
  }
  send(raw: string) {
    const msg = JSON.parse(raw) as FakeCdpSocket['sent'][number];
    this.sent.push(msg);
    const reply = FakeCdpSocket.reply(msg);
    queueMicrotask(() => this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(reply) })));
  }
  close() {
    this.closed = true;
  }
}

function useSocket(t: TestContext, overrides: Partial<Pick<typeof FakeCdpSocket, 'connectEvent' | 'reply'>>) {
  const { connectEvent, reply } = FakeCdpSocket;
  Object.assign(FakeCdpSocket, overrides);
  t.after(() => Object.assign(FakeCdpSocket, { connectEvent, reply }));
}

async function setupWith(t: TestContext, stealth: StealthTier, created: unknown = { id: 'abc', cdpUrl: CDP_URL }) {
  const requests: { method: string; url: string; body: unknown }[] = [];
  const originalFetch = globalThis.fetch;
  const originalWebSocket = globalThis.WebSocket;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    requests.push({ method: String(init.method), url, body: JSON.parse(String(init.body)) });
    return new Response(init.method === 'POST' ? JSON.stringify(created) : '{}', { status: 200 });
  }) as typeof fetch;
  globalThis.WebSocket = FakeCdpSocket as unknown as typeof WebSocket;
  FakeCdpSocket.sockets = [];
  t.after(() => {
    globalThis.fetch = originalFetch;
    globalThis.WebSocket = originalWebSocket;
  });
  const stops = () => requests.filter((r) => r.method === 'PATCH').map((r) => r.url);
  return { run: () => browserusecloud.setup({ stealth, target: TARGET }), requests, stops };
}

test('the none tier turns CAPTCHA solving off over CDP and reports the switch as setup overhead', async (t) => {
  const { run, requests } = await setupWith(t, 'none');
  const session = await run();
  assert.deepEqual(
    requests.map((r) => r.body),
    [{ proxyCountryCode: null }],
  );
  assert.equal(FakeCdpSocket.sockets.length, 1);
  const [socket] = FakeCdpSocket.sockets;
  assert.equal(socket.url, CDP_URL);
  assert.deepEqual(
    socket.sent.map(({ method, params, sessionId }) => ({ method, params, sessionId })),
    [{ method: 'BrowserUse.setCaptchaSolverEnabled', params: { enabled: false }, sessionId: undefined }],
  );
  assert.equal(socket.closed, true);
  assert.equal(session.browserWSEndpoint, CDP_URL);
  assert.equal(typeof session.setupOverheadMs, 'number');
});

test('the full tier leaves CAPTCHA solving on, opens no extra connection and reports no overhead', async (t) => {
  const { run, requests } = await setupWith(t, 'full');
  const session = await run();
  assert.deepEqual(
    requests.map((r) => r.body),
    [{}],
  );
  assert.equal(FakeCdpSocket.sockets.length, 0);
  assert.equal(session.setupOverheadMs, undefined);
});

for (const [name, overrides, message] of [
  [
    'returns an error',
    { reply: (msg: { id: number }) => ({ id: msg.id, error: { message: 'not found' } }) },
    /not found/,
  ],
  [
    'still reports the solver on',
    { reply: (msg: { id: number }) => ({ id: msg.id, result: { enabled: true } }) },
    /solver still reported enabled/,
  ],
  ['fails to connect', { connectEvent: 'error' as const }, /CDP connection failed/],
] as const) {
  test(`a none session whose solver switch ${name} fails setup and is stopped`, async (t) => {
    useSocket(t, overrides);
    const { run, stops } = await setupWith(t, 'none');
    await assert.rejects(run(), (err: unknown) => {
      assert.match(String(err), /could not turn off Browser Use CAPTCHA solving/);
      assert.match(String(err), message);
      return true;
    });
    assert.deepEqual(stops(), ['https://api.browser-use.com/api/v4/browsers/abc']);
    assert.equal(FakeCdpSocket.sockets[0].closed, true);
  });
}

test('a create response without a cdpUrl fails with that reason and stops the session', async (t) => {
  const { run, stops } = await setupWith(t, 'none', { id: 'abc' });
  await assert.rejects(run(), /returned no id or cdpUrl/);
  assert.deepEqual(stops(), ['https://api.browser-use.com/api/v4/browsers/abc']);
  assert.equal(FakeCdpSocket.sockets.length, 0);
});
