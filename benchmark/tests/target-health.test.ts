import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { checkTargetHealth } from '../target-health.js';

test('target-health checks report evidence without calling missing text a confirmed stale target', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/present' }).end();
      return;
    }
    if (req.url === '/slow') return;
    if (req.url === '/slow-body') {
      res.writeHead(200);
      res.flushHeaders();
      return;
    }
    if (req.url === '/oversized') {
      res.writeHead(200);
      res.end('x'.repeat(2 * 1024 * 1024) + 'expected product');
      return;
    }
    res.writeHead(req.url === '/gone' ? 410 : req.url === '/blocked' ? 403 : 200);
    res.end(req.url === '/present' ? '<h1>Expected Product</h1>' : '<h1>Other content</h1>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const check = (path: string) =>
      checkTargetHealth({ id: path, url: `${base}${path}`, containsText: 'expected product' }, 1000);
    assert.equal((await check('/present')).outcome, 'assertion-present');
    assert.deepEqual(await check('/redirect'), {
      target: '/redirect',
      outcome: 'assertion-present',
      status: 200,
      redirected: true,
    });
    assert.equal((await check('/missing')).outcome, 'assertion-unverified');
    assert.equal((await check('/oversized')).outcome, 'assertion-unverified');
    assert.equal((await check('/blocked')).outcome, 'http-error');
    assert.equal((await check('/gone')).status, 410);
    const timeout = await checkTargetHealth({ id: 'slow', url: `${base}/slow`, containsText: 'x' }, 20);
    assert.deepEqual(timeout, { target: 'slow', outcome: 'fetch-failed' });
    assert.deepEqual(await check('/slow-body'), {
      target: '/slow-body',
      outcome: 'fetch-failed',
      status: 200,
      redirected: false,
    });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
