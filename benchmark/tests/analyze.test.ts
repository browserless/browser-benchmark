// Tests that stored Track 1 Browserless results remain distinguishable by configured fleet endpoint.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

test('analyze displays Browserless endpoint identity for Track 1 rows', () => {
  const script = fileURLToPath(new URL('../analyze.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  const dir = mkdtempSync(join(tmpdir(), 'browser-benchmark-analyze-'));
  const resultPath = join(dir, 'track1.jsonl');
  const row = {
    provider: 'browserless',
    stealthTier: 'none',
    region: 'eu-west',
    concurrency: 1,
    targetSet: 'baseline',
    target: 'example',
    url: 'https://example.test',
    firstBatch: { isIsolatedColdStart: true, iterations: [] },
    sessionReady: null,
    navigation: null,
    fullRoundTrip: { meanMs: 42, medianMs: 42, stdDevMs: 0, minMs: 42, maxMs: 42 },
    navigationModel: 'client',
    failureRate: 0,
    blockedRate: 0,
    bypassRate: 1,
    sampleSize: 1,
    allFailed: false,
    proxyBytesTransferred: null,
    captchaSolveRate: null,
    cost: null,
    proxyGbMeasured: false,
    captchaSolvesMeasured: false,
  };

  try {
    writeFileSync(
      resultPath,
      [
        JSON.stringify({
          type: 'run_metadata',
          track: 'track1',
          timestamp: '2026-09-01T00:00:00.000Z',
          gitSha: null,
          gitDirty: null,
          nodeVersion: process.version,
          region: 'eu-west',
        }),
        JSON.stringify({ ...row, browserlessWsEndpoint: 'wss://production-ams.browserless.io' }),
        JSON.stringify({ ...row, provider: 'browserbase', providerRegion: 'eu-central-1' }),
        '',
      ].join('\n'),
    );
    const result = spawnSync(tsx, [script, resultPath], {
      encoding: 'utf8',
      env: { ...process.env, TSX_TSCONFIG_PATH: undefined },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Endpoint/);
    assert.match(result.stdout, /wss:\/\/production-ams\.browserless\.io/);
    assert.match(result.stdout, /Provider region/);
    assert.match(result.stdout, /eu-central-1/);
    assert.match(result.stdout, /EU West/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
