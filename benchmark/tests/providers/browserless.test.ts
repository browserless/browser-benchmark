import { test, type Mock, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import Browserless from '@browserless.io/bap-ts';
import type { Target } from '../../providers/targets.js';
import { PROTOCOL_TIMEOUT_MS, STEALTH_DEADLINES, type IterationResult } from '../../providers/runner.js';

const { navigationMs: NAVIGATION_TIMEOUT_MS, contentMs: CONTENT_WINDOW_MS } = STEALTH_DEADLINES.full;

const TARGET: Target = {
  id: 'test',
  url: 'https://example.test',
  containsText: 'Example',
};

// The adapter reads its key at import, so the fixture key is set before the first import.
process.env.BROWSERLESS_API_KEY = 'test-token';
const { bandwidthProbe } = await import('../../providers/browserless.js');
const realAttach = bandwidthProbe.attach;
const attachMock = () => bandwidthProbe.attach as unknown as Mock<typeof realAttach>;

// Mock BAP pages have no reconnect(); give every test a silent probe unless it installs its own.
test.beforeEach((t) => {
  (t as TestContext).mock.method(bandwidthProbe, 'attach', async () => ({ bytes: () => 0, detach: async () => {} }));
});

test('browserless setup uses BROWSERLESS_WS_ENDPOINT as its base URL', async () => {
  const originalEndpoint = process.env.BROWSERLESS_WS_ENDPOINT;
  const originalApiKey = process.env.BROWSERLESS_API_KEY;
  process.env.BROWSERLESS_WS_ENDPOINT = 'wss://production-ams.browserless.io/';
  process.env.BROWSERLESS_API_KEY = 'test-token';

  try {
    const { browserless } = await import('../../providers/browserless.js');
    const session = await browserless.setup({ stealth: 'none', target: TARGET });
    assert.equal(session.browserWSEndpoint, 'wss://production-ams.browserless.io/?token=test-token');
  } finally {
    if (originalEndpoint === undefined) delete process.env.BROWSERLESS_WS_ENDPOINT;
    else process.env.BROWSERLESS_WS_ENDPOINT = originalEndpoint;
    if (originalApiKey === undefined) delete process.env.BROWSERLESS_API_KEY;
    else process.env.BROWSERLESS_API_KEY = originalApiKey;
  }
});

test('browserless setup keeps the default token-only URL when launch args are omitted', async () => {
  const originalEndpoint = process.env.BROWSERLESS_WS_ENDPOINT;
  const originalApiKey = process.env.BROWSERLESS_API_KEY;
  delete process.env.BROWSERLESS_WS_ENDPOINT;
  process.env.BROWSERLESS_API_KEY = 'test-token';
  try {
    const { browserless } = await import('../../providers/browserless.js');
    const session = await browserless.setup({ stealth: 'none', target: TARGET });
    assert.equal(session.browserWSEndpoint, 'wss://production-sfo.browserless.io/?token=test-token');
    assert.equal(session.browserWSEndpoint.includes('launch='), false);
  } finally {
    if (originalEndpoint === undefined) delete process.env.BROWSERLESS_WS_ENDPOINT;
    else process.env.BROWSERLESS_WS_ENDPOINT = originalEndpoint;
    if (originalApiKey === undefined) delete process.env.BROWSERLESS_API_KEY;
    else process.env.BROWSERLESS_API_KEY = originalApiKey;
  }
});

test('browserless setup encodes custom launch args only when the capability probe supplies them', async () => {
  const originalEndpoint = process.env.BROWSERLESS_WS_ENDPOINT;
  const originalApiKey = process.env.BROWSERLESS_API_KEY;
  delete process.env.BROWSERLESS_WS_ENDPOINT;
  process.env.BROWSERLESS_API_KEY = 'test-token';
  try {
    const { browserless } = await import('../../providers/browserless.js');
    const session = await browserless.setup({
      stealth: 'none',
      target: TARGET,
      launchArgs: ['--window-size=1366,768', '--force-device-scale-factor=2'],
    });
    const url = new URL(session.browserWSEndpoint);
    assert.equal(url.searchParams.get('token'), 'test-token');
    assert.deepEqual(JSON.parse(url.searchParams.get('launch') ?? ''), {
      args: ['--window-size=1366,768', '--force-device-scale-factor=2'],
    });
  } finally {
    if (originalEndpoint === undefined) delete process.env.BROWSERLESS_WS_ENDPOINT;
    else process.env.BROWSERLESS_WS_ENDPOINT = originalEndpoint;
    if (originalApiKey === undefined) delete process.env.BROWSERLESS_API_KEY;
    else process.env.BROWSERLESS_API_KEY = originalApiKey;
  }
});

test('browserless setup defaults to the existing SFO endpoint when no override is set', async () => {
  const originalEndpoint = process.env.BROWSERLESS_WS_ENDPOINT;

  try {
    const { browserless } = await import('../../providers/browserless.js');
    for (const endpoint of [undefined, '', '   ']) {
      if (endpoint === undefined) delete process.env.BROWSERLESS_WS_ENDPOINT;
      else process.env.BROWSERLESS_WS_ENDPOINT = endpoint;
      const session = await browserless.setup({ stealth: 'none', target: TARGET });
      assert.equal(new URL(session.browserWSEndpoint).origin, 'wss://production-sfo.browserless.io');
    }
  } finally {
    if (originalEndpoint === undefined) delete process.env.BROWSERLESS_WS_ENDPOINT;
    else process.env.BROWSERLESS_WS_ENDPOINT = originalEndpoint;
  }
});

test('browserless full-stealth uses BROWSERLESS_WS_ENDPOINT for BrowserQL', async () => {
  const originalEndpoint = process.env.BROWSERLESS_WS_ENDPOINT;
  const originalConnect = Browserless.connect;
  process.env.BROWSERLESS_WS_ENDPOINT = 'wss://production-ams.browserless.io/';
  let connectedEndpoint: string | undefined;

  Browserless.connect = ((options: Parameters<typeof Browserless.connect>[0]) => {
    connectedEndpoint = options.browserWSEndpoint;
    return {
      newPage: async () => ({
        goto: async () => {},
        solve: async () => ({ found: false }),
        evaluate: async () => '<body>Example</body>',
        close: async () => {},
      }),
      close: async () => {},
    } as unknown as ReturnType<typeof Browserless.connect>;
  }) as typeof Browserless.connect;

  try {
    const { browserless } = await import('../../providers/browserless.js');
    const result = await browserless.runIteration!({ stealth: 'full', target: TARGET });
    assert.match(connectedEndpoint!, /^wss:\/\/production-ams\.browserless\.io\/stealth\/bql\?/);
    assert.equal(new URL(connectedEndpoint!).searchParams.has('proxySticky'), false);
    assert.equal(result.navigationModel, 'client');
  } finally {
    Browserless.connect = originalConnect;
    if (originalEndpoint === undefined) delete process.env.BROWSERLESS_WS_ENDPOINT;
    else process.env.BROWSERLESS_WS_ENDPOINT = originalEndpoint;
  }
});

test('browserless full-stealth polls content after solving without waiting for another navigation', async () => {
  const originalConnect = Browserless.connect;
  let navigationWaits = 0;
  let contentCalls = 0;

  Browserless.connect = (() =>
    ({
      newPage: async () => ({
        goto: async () => {},
        solve: async () => ({ found: true, solved: true }),
        waitForNavigation: async () => {
          navigationWaits++;
        },
        evaluate: async () => (++contentCalls === 1 ? '<body>Loading</body>' : '<body>Example</body>'),
        close: async () => {},
      }),
      close: async () => {},
    }) as unknown as ReturnType<typeof Browserless.connect>) as typeof Browserless.connect;

  try {
    const { browserless } = await import('../../providers/browserless.js');
    const result = await browserless.runIteration!({ stealth: 'full', target: TARGET });
    assert.equal(result.failed, false);
    assert.equal(result.blocked, false);
    assert.equal(result.captchaSolved, true);
    assert.equal(contentCalls, 2);
    assert.equal(navigationWaits, 0);
  } finally {
    Browserless.connect = originalConnect;
  }
});

test('browserless full-stealth marks a detected unsolved challenge as blocked despite matching page text', async () => {
  const originalConnect = Browserless.connect;
  let contentCalls = 0;

  Browserless.connect = (() =>
    ({
      newPage: async () => ({
        goto: async () => {},
        solve: async () => ({ found: true, solved: false, error: 'Captcha could not be solved' }),
        evaluate: async () => {
          contentCalls++;
          return '<body>Example</body>';
        },
        close: async () => {},
      }),
      close: async () => {},
    }) as unknown as ReturnType<typeof Browserless.connect>) as typeof Browserless.connect;

  try {
    const { browserless } = await import('../../providers/browserless.js');
    const result = await browserless.runIteration!({ stealth: 'full', target: TARGET });
    assert.equal(result.failed, false);
    assert.equal(result.blocked, true);
    assert.equal(result.captchaSolved, false);
    assert.match(result.errorMessage!, /captcha challenge remained unsolved/);
    assert.equal(contentCalls, 0);
  } finally {
    Browserless.connect = originalConnect;
  }
});

/** Drive the actual adapter with an in-memory BAP session; no credentials or paid requests are used. */
async function withMockPage(
  overrides: Record<string, unknown>,
  check: (result: IterationResult, calls: string[]) => void,
): Promise<void> {
  const originalConnect = Browserless.connect;
  const calls: string[] = [];
  const defaults = {
    goto: async () => {
      calls.push('goto');
    },
    solve: async () => {
      calls.push('solve');
      return { found: false };
    },
    evaluate: async () => {
      calls.push('content');
      return '<p>Example</p>';
    },
    close: async () => {
      calls.push('page.close');
    },
  };
  Browserless.connect = (() =>
    ({
      newPage: async () => ({ ...defaults, ...overrides }),
      close: async () => {
        calls.push('browser.close');
      },
    }) as unknown as ReturnType<typeof Browserless.connect>) as typeof Browserless.connect;
  try {
    const { browserless } = await import('../../providers/browserless.js');
    check(await browserless.runIteration!({ stealth: 'full', target: TARGET }), calls);
    assert.equal(calls.at(-1), 'browser.close');
  } finally {
    Browserless.connect = originalConnect;
  }
}

const NAVIGATION_TIMEOUT = 'Timeout of 60,000ms reached waiting for page navigation (requestId: fixture)';

test('Browserless full-stealth uses the same full-tier navigation deadline and RPC timeout as CDP providers', async () => {
  const originalConnect = Browserless.connect;
  let connectOptions: Parameters<typeof Browserless.connect>[0] | undefined;
  let gotoOptions: unknown;
  Browserless.connect = ((options: Parameters<typeof Browserless.connect>[0]) => {
    connectOptions = options;
    return {
      newPage: async () => ({
        goto: async (_url: string, options: unknown) => {
          gotoOptions = options;
        },
        solve: async () => ({ found: false }),
        evaluate: async () => '<p>Example</p>',
      }),
      close: async () => {},
    } as unknown as ReturnType<typeof Browserless.connect>;
  }) as typeof Browserless.connect;
  try {
    const { browserless } = await import('../../providers/browserless.js');
    await browserless.runIteration!({ stealth: 'full', target: TARGET });
    assert.deepEqual(gotoOptions, { waitUntil: 'domContentLoaded', timeout: NAVIGATION_TIMEOUT_MS });
    assert.equal(connectOptions?.timeout, PROTOCOL_TIMEOUT_MS);
    assert.equal(connectOptions?.connectTimeout, PROTOCOL_TIMEOUT_MS);
  } finally {
    Browserless.connect = originalConnect;
  }
});

test('Browserless treats a navigation timeout as a failure, like every other provider', async () => {
  await withMockPage(
    {
      goto: async () => {
        throw new Error(NAVIGATION_TIMEOUT);
      },
    },
    (result, calls) => {
      assert.equal(result.failed, true);
      assert.equal(result.blocked, false);
      assert.equal(result.captchaSolved, undefined);
      assert.equal(result.errorMessage, NAVIGATION_TIMEOUT);
      assert.deepEqual(calls, ['browser.close']);
    },
  );
});

test('Browserless full-stealth classifies a target HTTP 429 as an infrastructure failure', async () => {
  await withMockPage(
    {
      goto: async () => ({
        status: 429,
        url: 'https://example.test/rate-limited',
      }),
      title: async () => 'Too Many Requests',
    },
    (result, calls) => {
      assert.equal(result.failed, true);
      assert.equal(result.blocked, false);
      assert.equal(result.captchaSolved, undefined);
      assert.match(result.errorMessage!, /target navigation returned HTTP 429/);
      assert.match(result.errorMessage!, /final URL https:\/\/example\.test\/rate-limited/);
      assert.match(result.errorMessage!, /title "Too Many Requests"/);
      assert.deepEqual(calls, ['browser.close']);
    },
  );
});

test('Browserless fails on authentication, transport or solve errors', async () => {
  for (const message of ['401 Unauthorized', 'WebSocket disconnected']) {
    await withMockPage(
      {
        goto: async () => {
          throw new Error(message);
        },
      },
      (result, calls) => {
        assert.equal(result.failed, true);
        assert.equal(result.errorMessage, message);
        assert.deepEqual(calls, ['browser.close']);
      },
    );
  }
  await withMockPage(
    {
      solve: async () => {
        throw new Error('WebSocket disconnected');
      },
    },
    (result) => {
      assert.equal(result.failed, true);
      assert.equal(result.errorMessage, 'WebSocket disconnected');
    },
  );
});

test('Browserless solves a challenge that appears after domcontentloaded within the same content window', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => (now += 3_000));
  let solves = 0;
  let reads = 0;
  await withMockPage(
    {
      solve: async (options: unknown) => {
        assert.deepEqual(options, { wait: false });
        return ++solves === 1 ? { found: false } : { found: true, solved: true };
      },
      evaluate: async () => (solves < 2 ? '<p>Challenge loading</p>' : (++reads, '<p>Example</p>')),
    },
    (result) => {
      assert.equal(result.failed, false);
      assert.equal(result.blocked, false);
      assert.equal(result.captchaSolved, true);
      assert.equal(solves, 2);
      assert.equal(reads, 1);
    },
  );
});

test('Browserless solving gets no time beyond the shared content window', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let entered!: () => void;
  const solveStarted = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const pending = withMockPage(
    {
      solve: async () => {
        entered();
        return new Promise(() => {});
      },
    },
    (result, calls) => {
      assert.equal(result.failed, false);
      assert.equal(result.blocked, true);
      assert.match(
        result.errorMessage!,
        new RegExp(`challenge solve exceeded the ${CONTENT_WINDOW_MS}ms content window`),
      );
      assert.ok(!calls.includes('content'));
    },
  );
  await solveStarted;
  t.mock.timers.tick(CONTENT_WINDOW_MS + 1);
  await pending;
});

test('Browserless reports missing content after the content window as blocked', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => (now += CONTENT_WINDOW_MS + 1_000));
  await withMockPage({ evaluate: async () => '<p>Access denied</p>' }, (result) => {
    assert.equal(result.failed, false);
    assert.equal(result.blocked, true);
    assert.match(result.errorMessage!, new RegExp(`expected content absent after ${CONTENT_WINDOW_MS}ms`));
  });
});

test('Browserless does not attempt a second paid solve after a successful solve', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => (now += 6_000));
  let solves = 0;
  await withMockPage(
    {
      solve: async () => {
        solves++;
        return { found: true, solved: true };
      },
      evaluate: async () => '<p>Access denied</p>',
    },
    (result) => {
      assert.equal(result.blocked, true);
      assert.equal(result.failed, false);
      assert.equal(solves, 1);
    },
  );
});

test('Browserless BQL gets the shared rate-limit retry when its dial is rejected with a 429', async (t) => {
  const { rateLimitClock } = await import('../../providers/_shared.js');
  const sleep = t.mock.method(rateLimitClock, 'sleep', async () => {});
  const originalConnect = Browserless.connect;
  let dials = 0;
  Browserless.connect = (() =>
    ({
      newPage: async () => {
        if (++dials === 1) throw new Error('Unexpected server response: 429');
        return {
          goto: async () => {},
          solve: async () => ({ found: false }),
          evaluate: async () => '<p>Example</p>',
        };
      },
      close: async () => {},
    }) as unknown as ReturnType<typeof Browserless.connect>) as typeof Browserless.connect;
  try {
    const { browserless } = await import('../../providers/browserless.js');
    const result = await browserless.runIteration!({ stealth: 'full', target: TARGET });
    assert.equal(result.failed, false);
    assert.equal(dials, 2);
    assert.equal(sleep.mock.callCount(), 1);
  } finally {
    Browserless.connect = originalConnect;
  }
});

test('Browserless cleanup failure cannot overturn verified content', async () => {
  const originalConnect = Browserless.connect;
  const originalError = console.error;
  const errors: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  Browserless.connect = (() =>
    ({
      newPage: async () => ({
        goto: async () => {},
        solve: async () => ({ found: false }),
        evaluate: async () => '<p>Example</p>',
        close: async () => {
          throw new Error('page cleanup failed');
        },
      }),
      close: async () => {
        throw new Error('browser cleanup failed');
      },
    }) as unknown as ReturnType<typeof Browserless.connect>) as typeof Browserless.connect;
  try {
    const { browserless } = await import('../../providers/browserless.js');
    const result = await browserless.runIteration!({ stealth: 'full', target: TARGET });
    assert.equal(result.failed, false);
    assert.equal(result.blocked, false);
    assert.equal(result.errorMessage, undefined);
    assert.equal(errors.length, 1);
  } finally {
    Browserless.connect = originalConnect;
    console.error = originalError;
  }
});

test('Browserless full-stealth reports the probe bytes and keeps probe time out of fullRoundTripMs', async (t) => {
  const calls: string[] = [];
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  attachMock().mock.mockImplementation(async () => {
    now += 1_000;
    calls.push('attach');
    return {
      bytes: () => 2_500_000,
      detach: async () => {
        now += 500;
        calls.push('detach');
      },
    };
  });
  await withMockPage(
    {
      goto: async () => {
        now += 2_000;
        calls.push('goto');
      },
    },
    (result) => {
      assert.equal(result.failed, false);
      assert.equal(result.proxyBytesTransferred, 2_500_000);
      assert.equal(result.fullRoundTripMs, 2_000);
      // Attached before navigation, so the target page's own bytes are counted.
      assert.deepEqual(calls, ['attach', 'goto', 'detach']);
    },
  );
});

test('Browserless leaves proxy bytes unmeasured, not zero, when the probe cannot attach', async () => {
  const originalError = console.error;
  const errors: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  attachMock().mock.mockImplementation(async () => {
    throw new Error('reconnect unavailable');
  });
  try {
    await withMockPage({}, (result) => {
      assert.equal(result.failed, false);
      assert.equal(result.blocked, false);
      assert.equal(result.proxyBytesTransferred, undefined);
    });
    assert.match(String(errors[0]?.[1]), /reconnect unavailable/);
  } finally {
    console.error = originalError;
  }
});

// Stands in for the global WebSocket: answers the probe's CDP commands like a browser endpoint would.
class FakeCdpSocket extends EventTarget {
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static last: FakeCdpSocket | undefined;
  readyState = 1;
  sent: { id: number; method: string; params: Record<string, unknown>; sessionId?: string }[] = [];
  constructor(
    readonly url: string,
    private readonly targets = [
      { targetId: 'worker-1', type: 'service_worker' },
      { targetId: 'page-1', type: 'page' },
    ],
    connectEvent: 'open' | 'error' = 'open',
  ) {
    super();
    FakeCdpSocket.last = this;
    queueMicrotask(() => this.dispatchEvent(new Event(connectEvent)));
  }
  send(raw: string) {
    const msg = JSON.parse(raw) as FakeCdpSocket['sent'][number];
    this.sent.push(msg);
    const result =
      msg.method === 'Target.getTargets'
        ? { targetInfos: this.targets }
        : msg.method === 'Target.attachToTarget'
          ? { sessionId: 'session-1' }
          : {};
    queueMicrotask(() => this.emit({ id: msg.id, result }));
  }
  emit(msg: unknown) {
    this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(msg) }));
  }
  close() {
    this.readyState = FakeCdpSocket.CLOSED;
    queueMicrotask(() => this.dispatchEvent(new Event('close')));
  }
}

function useFakeWebSocket(t: TestContext, socket: typeof FakeCdpSocket = FakeCdpSocket) {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = socket as unknown as typeof WebSocket;
  t.after(() => {
    globalThis.WebSocket = original;
  });
}

const reconnectingPage = (onReconnect?: (options: unknown) => void) =>
  ({
    reconnect: async (options: unknown) => {
      onReconnect?.(options);
      return { browserWSEndpoint: 'wss://production-sfo.browserless.io/e/abc/chromium/stealth/reconnect/123' };
    },
  }) as unknown as Parameters<typeof realAttach>[0];

test('bandwidthProbe sums the page session loadingFinished bytes over a bare CDP connection', async (t) => {
  useFakeWebSocket(t);
  let reconnectOptions: unknown;
  const probe = await realAttach(reconnectingPage((options) => (reconnectOptions = options)));
  const socket = FakeCdpSocket.last!;
  socket.emit({ method: 'Network.loadingFinished', sessionId: 'session-1', params: { encodedDataLength: 1_000 } });
  socket.emit({ method: 'Network.loadingFinished', sessionId: 'session-1', params: { encodedDataLength: 234 } });
  socket.emit({ method: 'Network.loadingFinished', sessionId: 'other', params: { encodedDataLength: 9_999 } });
  assert.equal(probe.bytes(), 1_234);
  // Only what byte counting needs: no Runtime/Page domains a page script could notice.
  assert.deepEqual(
    socket.sent.map(({ method, params, sessionId }) => ({ method, params, sessionId })),
    [
      { method: 'Target.getTargets', params: {}, sessionId: undefined },
      { method: 'Target.attachToTarget', params: { targetId: 'page-1', flatten: true }, sessionId: undefined },
      { method: 'Network.enable', params: {}, sessionId: 'session-1' },
    ],
  );
  assert.deepEqual(reconnectOptions, { timeout: 5_000 });
  assert.equal(new URL(socket.url).searchParams.get('token'), 'test-token');
  await probe.detach();
  assert.equal(socket.readyState, FakeCdpSocket.CLOSED);
});

test('bandwidthProbe closes its connection when the session has no page target', async (t) => {
  useFakeWebSocket(
    t,
    class extends FakeCdpSocket {
      constructor(url: string) {
        super(url, []);
      }
    },
  );
  await assert.rejects(realAttach(reconnectingPage()), /no page target/);
  assert.equal(FakeCdpSocket.last!.readyState, FakeCdpSocket.CLOSED);
});

test('bandwidthProbe rejects and closes its connection when a CDP command returns an error', async (t) => {
  useFakeWebSocket(
    t,
    class extends FakeCdpSocket {
      send(raw: string) {
        const msg = JSON.parse(raw) as { id: number };
        queueMicrotask(() => this.emit({ id: msg.id, error: { message: 'boom' } }));
      }
    },
  );
  await assert.rejects(realAttach(reconnectingPage()), /CDP Target\.getTargets failed: boom/);
  assert.equal(FakeCdpSocket.last!.readyState, FakeCdpSocket.CLOSED);
});

test('bandwidthProbe rejects and closes its connection when the socket fails to connect', async (t) => {
  useFakeWebSocket(
    t,
    class extends FakeCdpSocket {
      constructor(url: string) {
        super(url, undefined, 'error');
      }
    },
  );
  await assert.rejects(realAttach(reconnectingPage()), /CDP connection failed/);
  assert.equal(FakeCdpSocket.last!.readyState, FakeCdpSocket.CLOSED);
});

test('bandwidthProbe ignores frames that are not JSON', async (t) => {
  useFakeWebSocket(t);
  const probe = await realAttach(reconnectingPage());
  const socket = FakeCdpSocket.last!;
  socket.dispatchEvent(Object.assign(new Event('message'), { data: 'not json' }));
  socket.emit({ method: 'Network.loadingFinished', sessionId: 'session-1', params: { encodedDataLength: 42 } });
  assert.equal(probe.bytes(), 42);
  await probe.detach();
});

test('bandwidthProbe reports bytes as unmeasured when the connection drops before detach', async (t) => {
  useFakeWebSocket(t);
  const probe = await realAttach(reconnectingPage());
  const socket = FakeCdpSocket.last!;
  socket.emit({ method: 'Network.loadingFinished', sessionId: 'session-1', params: { encodedDataLength: 500 } });
  socket.close();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(probe.bytes(), undefined);
  await probe.detach();
});

test('bandwidthProbe reports bytes as unmeasured while the connection is closing', async (t) => {
  useFakeWebSocket(t);
  const probe = await realAttach(reconnectingPage());
  const socket = FakeCdpSocket.last!;
  socket.emit({ method: 'Network.loadingFinished', sessionId: 'session-1', params: { encodedDataLength: 500 } });
  // The server's close frame has arrived but the close event hasn't fired yet.
  socket.readyState = FakeCdpSocket.CLOSING;
  assert.equal(probe.bytes(), undefined);
  await probe.detach();
});

test('Browserless bounds a stalled probe attach and closes a listener that connects late', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const originalError = console.error;
  const errors: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  let connectLate!: (probe: { bytes: () => number; detach: () => Promise<void> }) => void;
  let lateDetached = false;
  let entered!: () => void;
  const attachStarted = new Promise<void>((resolve) => {
    entered = resolve;
  });
  attachMock().mock.mockImplementation(
    () =>
      new Promise((resolve) => {
        connectLate = resolve;
        entered();
      }),
  );
  try {
    const pending = withMockPage({}, (result) => {
      assert.equal(result.failed, false);
      assert.equal(result.proxyBytesTransferred, undefined);
    });
    await attachStarted;
    t.mock.timers.tick(PROTOCOL_TIMEOUT_MS + 1);
    await pending;
    assert.match(String(errors[0]?.[1]), /bandwidth listener attach exceeded/);
    connectLate({
      bytes: () => 0,
      detach: async () => {
        lateDetached = true;
      },
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(lateDetached, true);
  } finally {
    console.error = originalError;
  }
});
