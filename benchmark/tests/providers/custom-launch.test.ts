// Unit tests for the opt-in custom launch-args capability probe. No live provider calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CUSTOM_LAUNCH_FLAGS,
  classifyLaunchArgsSupport,
  deviceScaleFactorApplied,
  formatCustomLaunchSummary,
  isLaunchArgRejection,
  launchFlagsApplied,
  probeProviderLaunchArgs,
  sanitizeProbeError,
  skippedProviderResult,
  windowSizeApplied,
  type LaunchProbeBrowser,
  type LaunchProbeDeps,
  type ObservedLaunchState,
} from '../../providers/custom-launch.js';
import { providers } from '../../providers/index.js';
import type { Provider } from '../../providers/types.js';

const APPLIED: ObservedLaunchState = { outerWidth: 1366, outerHeight: 768, devicePixelRatio: 2 };
const DEFAULT_WINDOW: ObservedLaunchState = { outerWidth: 1280, outerHeight: 720, devicePixelRatio: 1 };

function fakeProvider(overrides: Partial<Provider> = {}): Provider {
  return {
    name: 'fixture',
    envKeys: [],
    setup: async () => ({ browserWSEndpoint: 'wss://example.test', stealthTier: 'none' }),
    teardown: async () => {},
    ...overrides,
  };
}

function fakeDeps(observed: ObservedLaunchState, clock = { now: 1_000 }): LaunchProbeDeps {
  const browser: LaunchProbeBrowser = {
    pages: async () => [
      {
        evaluate: async () => observed,
      },
    ],
    newPage: async () => ({
      evaluate: async () => observed,
    }),
    close: async () => {
      clock.now += 5;
    },
  };
  return {
    now: () => clock.now,
    connect: async () => {
      clock.now += 20;
      return browser;
    },
  };
}

test('window size and device scale verification require the probe values exactly', () => {
  assert.equal(windowSizeApplied(APPLIED), true);
  assert.equal(deviceScaleFactorApplied(APPLIED), true);
  assert.equal(launchFlagsApplied(APPLIED), true);
  assert.equal(windowSizeApplied(DEFAULT_WINDOW), false);
  assert.equal(deviceScaleFactorApplied(DEFAULT_WINDOW), false);
  assert.equal(launchFlagsApplied({ ...APPLIED, devicePixelRatio: 1 }), false);
  assert.equal(launchFlagsApplied({ ...APPLIED, outerWidth: 1365 }), false);
});

test('classification covers the four auditable outcomes', () => {
  assert.equal(
    classifyLaunchArgsSupport({
      launchArgsExposed: false,
      apiAccepted: false,
      flagsApplied: false,
      restricted: false,
    }),
    'unsupported',
  );
  assert.equal(
    classifyLaunchArgsSupport({
      launchArgsExposed: true,
      apiAccepted: false,
      flagsApplied: false,
      restricted: true,
    }),
    'restricted',
  );
  assert.equal(
    classifyLaunchArgsSupport({
      launchArgsExposed: true,
      apiAccepted: true,
      flagsApplied: false,
      restricted: false,
    }),
    'accepted_not_applied',
  );
  assert.equal(
    classifyLaunchArgsSupport({
      launchArgsExposed: true,
      apiAccepted: true,
      flagsApplied: true,
      restricted: false,
    }),
    'verified_supported',
  );
});

test('allowlist and unsupported-argument errors classify as restricted, not auth or rate limits', () => {
  assert.equal(isLaunchArgRejection(new Error('browserArgs rejected: flag not on allowlist')), true);
  assert.equal(
    isLaunchArgRejection(new Error('Hyperbrowser request failed: 400 unsupported argument --window-size')),
    true,
  );
  assert.equal(isLaunchArgRejection(new Error('launch.args contains a disallowed chrome flag')), true);
  assert.equal(isLaunchArgRejection(new Error('request failed: 401 unauthorized')), false);
  assert.equal(isLaunchArgRejection(new Error('request failed: 429 too many requests')), false);
  assert.equal(isLaunchArgRejection(new Error('connect ECONNRESET')), false);
});

test('probe errors redact tokens and websocket endpoints', () => {
  assert.equal(
    sanitizeProbeError('connect failed wss://example.test/?token=secret-token'),
    'connect failed wss://REDACTED',
  );
});

test('unsupported adapters are classified without opening a session', async () => {
  let opened = 0;
  const provider = fakeProvider({
    setup: async () => {
      opened += 1;
      return { browserWSEndpoint: 'wss://example.test', stealthTier: 'none' };
    },
  });
  const result = await probeProviderLaunchArgs(provider, fakeDeps(APPLIED));
  assert.equal(opened, 0);
  assert.equal(result.classification, 'unsupported');
  assert.equal(result.launchArgsExposed, false);
  assert.equal(result.defaultStartup, null);
});

test('verified_supported records default and custom startup timings', async () => {
  const seen: Array<readonly string[] | undefined> = [];
  const clock = { now: 5_000 };
  const provider = fakeProvider({
    launchArgsParameter: 'launch.args',
    setup: async ({ launchArgs }) => {
      seen.push(launchArgs);
      clock.now += 40;
      return { browserWSEndpoint: 'wss://example.test', stealthTier: 'none' };
    },
  });
  const result = await probeProviderLaunchArgs(provider, fakeDeps(APPLIED, clock));
  assert.deepEqual(seen, [undefined, CUSTOM_LAUNCH_FLAGS]);
  assert.equal(result.classification, 'verified_supported');
  assert.equal(result.windowSizeApplied, true);
  assert.equal(result.deviceScaleFactorApplied, true);
  assert.deepEqual(result.observed, APPLIED);
  assert.equal(result.defaultStartup?.sessionReadyMs, 60);
  assert.equal(result.customLaunchStartup?.sessionReadyMs, 60);
  assert.ok((result.defaultStartup?.fullRoundTripMs ?? 0) >= 60);
});

test('accepted_not_applied when the API opens a session but Chromium ignores the flags', async () => {
  const provider = fakeProvider({ launchArgsParameter: 'browserArgs' });
  const result = await probeProviderLaunchArgs(provider, fakeDeps(DEFAULT_WINDOW));
  assert.equal(result.classification, 'accepted_not_applied');
  assert.equal(result.windowSizeApplied, false);
  assert.equal(result.deviceScaleFactorApplied, false);
  assert.deepEqual(result.observed, DEFAULT_WINDOW);
});

test('restricted when the launch-args session is rejected', async () => {
  const provider = fakeProvider({
    launchArgsParameter: 'chrome_args',
    setup: async ({ launchArgs }) => {
      if (launchArgs) throw new Error('chrome_args rejected: flag is not allowed');
      return { browserWSEndpoint: 'wss://example.test', stealthTier: 'none' };
    },
  });
  const result = await probeProviderLaunchArgs(provider, fakeDeps(APPLIED));
  assert.equal(result.classification, 'restricted');
  assert.match(result.errorMessage ?? '', /not allowed/);
  assert.ok(result.defaultStartup);
  assert.equal(result.customLaunchStartup, null);
});

test('non-rejection probe failures stay unclassified instead of being forced into restricted', async () => {
  const provider = fakeProvider({
    launchArgsParameter: 'launch.args',
    setup: async ({ launchArgs }) => {
      if (launchArgs) throw new Error('connect ECONNRESET');
      return { browserWSEndpoint: 'wss://example.test', stealthTier: 'none' };
    },
  });
  const result = await probeProviderLaunchArgs(provider, fakeDeps(APPLIED));
  assert.equal(result.classification, null);
  assert.match(result.errorMessage ?? '', /ECONNRESET/);
});

test('summary lists classification and startup comparison', () => {
  const summary = formatCustomLaunchSummary([
    {
      provider: 'fixture',
      classification: 'verified_supported',
      launchArgsExposed: true,
      launchArgsParameter: 'launch.args',
      skipped: false,
      defaultStartup: { sessionReadyMs: 10, fullRoundTripMs: 20 },
      customLaunchStartup: { sessionReadyMs: 12, fullRoundTripMs: 22 },
      observed: APPLIED,
      windowSizeApplied: true,
      deviceScaleFactorApplied: true,
    },
    skippedProviderResult(fakeProvider({ name: 'other' }), ['OTHER_API_KEY']),
  ]);
  assert.match(summary, /fixture: verified_supported/);
  assert.match(summary, /sessionReadyMs default=10 custom=12/);
  assert.match(summary, /other: skipped/);
  assert.match(summary, /separate from the Track 1 Speed leaderboard/);
});

test('only adapters with a documented raw launch-args field opt into the live probe', () => {
  const exposed = Object.fromEntries(
    providers.map((provider) => [provider.name, provider.launchArgsParameter ?? null]),
  );
  assert.deepEqual(exposed, {
    browserless: 'launch.args',
    browserbase: null,
    hyperbrowser: 'browserArgs',
    anchorbrowser: null,
    steel: null,
    kernel: null,
    notte: 'chrome_args',
    browserusecloud: null,
    driver: null,
  });
});

test('custom-launch CLI rejects an unknown provider before writing results', () => {
  const script = fileURLToPath(new URL('../../run-custom-launch.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  const cwd = mkdtempSync(join(tmpdir(), 'browser-benchmark-custom-launch-invalid-'));
  try {
    const result = spawnSync(tsx, [script, '--provider', 'unknown-provider'], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, TSX_TSCONFIG_PATH: undefined },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Unknown --provider.*unknown-provider/);
    assert.equal(existsSync(join(cwd, 'results')), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('custom-launch CLI skips providers with missing keys and writes a capability report', () => {
  const script = fileURLToPath(new URL('../../run-custom-launch.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  const cwd = mkdtempSync(join(tmpdir(), 'browser-benchmark-custom-launch-skip-'));
  const providerEnv = Object.fromEntries(providers.flatMap((provider) => provider.envKeys.map((key) => [key, ''])));
  try {
    const result = spawnSync(tsx, [script, '--provider', 'steel'], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, ...providerEnv, TSX_TSCONFIG_PATH: undefined },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /SKIP: steel/);
    const report = JSON.parse(result.stdout) as {
      type: string;
      providers: Array<{ provider: string; skipped: boolean }>;
    };
    assert.equal(report.type, 'custom_launch_capability');
    assert.equal(report.providers[0]?.provider, 'steel');
    assert.equal(report.providers[0]?.skipped, true);
    const files = readdirSync(join(cwd, 'results')).filter((name) => name.startsWith('custom-launch-'));
    assert.equal(files.length, 1);
    assert.match(readFileSync(join(cwd, 'results', files[0]!), 'utf8'), /"type": "custom_launch_capability"/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
