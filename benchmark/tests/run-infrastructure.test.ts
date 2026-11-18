import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { providers } from '../providers/index.js';
import { BASELINE_TARGETS } from '../providers/targets.js';

test('run-infrastructure rejects invalid selections before writing results', async (t) => {
  const script = fileURLToPath(new URL('../run-infrastructure.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  const cases = [
    {
      name: 'unknown provider among valid selections',
      args: ['--provider', 'browserless', '--provider', 'unknown-provider'],
      error: /Unknown --provider.*unknown-provider/,
    },
    {
      name: 'no runnable cells',
      args: ['--provider', 'browserless', '--targets', 'baseline', '--target', BASELINE_TARGETS[0].id, '--n', '1'],
      error: /No runnable Track 1 cells selected/,
    },
  ];
  const providerEnv = Object.fromEntries(providers.flatMap((provider) => provider.envKeys.map((key) => [key, ''])));

  for (const scenario of cases) {
    await t.test(scenario.name, () => {
      const cwd = mkdtempSync(join(tmpdir(), 'browser-benchmark-run-infrastructure-invalid-'));
      try {
        const result = spawnSync(tsx, [script, ...scenario.args], {
          cwd,
          encoding: 'utf8',
          env: { ...process.env, ...providerEnv, BROWSERLESS_WS_ENDPOINT: '', TSX_TSCONFIG_PATH: undefined },
        });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, scenario.error);
        assert.equal(existsSync(join(cwd, 'results')), false);
      } finally {
        rmSync(cwd, { recursive: true, force: true });
      }
    });
  }
});

test('run-infrastructure rejects a tampered snapshot before planning or provider calls', () => {
  const script = fileURLToPath(new URL('../run-infrastructure.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  const cwd = mkdtempSync(join(tmpdir(), 'browser-benchmark-tampered-snapshot-'));
  try {
    const source = JSON.parse(readFileSync('benchmark/corpus/snapshots/2026-10.json', 'utf8'));
    const snapshotPath = join(cwd, 'tampered.json');
    writeFileSync(snapshotPath, `${JSON.stringify({ ...source, seed: 'tampered' })}\n`);
    const result = spawnSync(tsx, [script, '--snapshot', snapshotPath, '--provider', 'browserless'], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        BROWSERLESS_API_KEY: 'must-not-be-used',
        BROWSERLESS_WS_ENDPOINT: '',
        TSX_TSCONFIG_PATH: undefined,
      },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /snapshot hash mismatch/);
    assert.equal(existsSync(join(cwd, 'results')), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('preflight warns once per target before scoring and never removes cells; default does not probe', () => {
  const script = fileURLToPath(new URL('../run-infrastructure.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  for (const enabled of [false, true]) {
    const cwd = mkdtempSync(join(tmpdir(), 'browser-benchmark-preflight-'));
    try {
      const code = `
        (async () => {
          const { providers } = await import(${JSON.stringify(new URL('../providers/index.ts', import.meta.url).href)});
          let probes = 0;
          globalThis.fetch = async () => { probes++; return new Response('Other content'); };
          const provider = providers.find(p => p.name === 'browserless');
          provider.runIteration = async () => {
            if (probes !== ${enabled ? 1 : 0}) throw new Error('preflight ordering or deduplication failed');
            return {sessionReadyMs:1,navigationMs:1,fullRoundTripMs:2,failed:false,blocked:false,navigationModel:'client'};
          };
          process.argv = ['node', '--provider', 'browserless', '--stealth', 'none',
            '--target', ${JSON.stringify(BASELINE_TARGETS[0].id)}, '--n', '5',
            ...${JSON.stringify(enabled ? ['--target-health-preflight'] : [])}];
          await import(${JSON.stringify(new URL('../run-infrastructure.ts', import.meta.url).href)});
        })();
      `;
      const result = spawnSync(tsx, ['--eval', code], {
        cwd,
        encoding: 'utf8',
        env: {
          ...process.env,
          BROWSERLESS_API_KEY: 'test',
          BROWSERLESS_WS_ENDPOINT: '',
          TSX_TSCONFIG_PATH: undefined,
        },
      });
      assert.equal(result.status, 0, result.stderr);
      const filename = readdirSync(join(cwd, 'results'))[0];
      const [header, ...rows] = readFileSync(join(cwd, 'results', filename), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.equal(rows.length, 2);
      assert.ok(rows.every((row) => row.bypassRate === 1));
      if (enabled) {
        assert.equal(header.targetHealth.length, 1);
        assert.equal(header.targetHealth[0].outcome, 'assertion-unverified');
        assert.match(result.stderr, /target remains in scoring/);
      } else {
        assert.equal(header.targetHealth, undefined);
        assert.doesNotMatch(result.stderr, /Target-health preflight/);
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
});
