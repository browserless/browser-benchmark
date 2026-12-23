// Opt-in custom launch arguments capability check. Does not run the Track 1 Speed matrix or write Track 1 rows.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { execSync } from 'node:child_process';
import { missingEnvKeys } from './env-check.js';
import { resolveGitDirty } from './git-provenance.js';
import { resolveRegion } from './region.js';
import { providers } from './providers/index.js';
import {
  CUSTOM_LAUNCH_FLAGS,
  CUSTOM_LAUNCH_SCHEMA_VERSION,
  formatCustomLaunchSummary,
  probeProviderLaunchArgs,
  skippedProviderResult,
  type CustomLaunchProviderResult,
} from './providers/custom-launch.js';

const args = parseArgs({
  options: {
    provider: { type: 'string', multiple: true },
  },
});

function resolveGitSha(): string | null {
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

function selectedProviders() {
  const requested = args.values.provider ?? [];
  const known = providers.map((provider) => provider.name);
  const unknown = [...new Set(requested.filter((name) => !known.includes(name)))];
  if (unknown.length) throw new Error(`Unknown --provider value(s): ${unknown.join(', ')}`);
  return requested.length ? providers.filter((provider) => requested.includes(provider.name)) : providers;
}

async function main() {
  const selected = selectedProviders();
  const results: CustomLaunchProviderResult[] = [];
  console.error(
    `Custom launch capability check: ${selected.length} provider(s). Flags: ${CUSTOM_LAUNCH_FLAGS.join(' ')}.`,
  );
  console.error('This command opens short provider sessions for adapters that expose launch args. It is billable.');

  for (const provider of selected) {
    const missing = missingEnvKeys(provider.envKeys);
    if (missing.length) {
      const skipped = skippedProviderResult(provider, missing);
      results.push(skipped);
      console.error(`SKIP: ${provider.name}: ${skipped.skipReason}`);
      continue;
    }
    console.error(`Probing ${provider.name}...`);
    results.push(await probeProviderLaunchArgs(provider));
  }

  mkdirSync('results', { recursive: true });
  const timestamp = new Date().toISOString();
  const path = join('results', `custom-launch-${timestamp.replace(/[:.]/g, '-')}.json`);
  const report = {
    type: 'custom_launch_capability',
    schemaVersion: CUSTOM_LAUNCH_SCHEMA_VERSION,
    timestamp,
    gitSha: resolveGitSha(),
    gitDirty: resolveGitDirty(),
    nodeVersion: process.version,
    region: resolveRegion(),
    flags: [...CUSTOM_LAUNCH_FLAGS],
    expected: {
      outerWidth: 1366,
      outerHeight: 768,
      devicePixelRatio: 2,
    },
    providers: results,
  };
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
  console.error(formatCustomLaunchSummary(results));
  console.error(`Wrote ${path}`);
  console.log(JSON.stringify(report));
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
