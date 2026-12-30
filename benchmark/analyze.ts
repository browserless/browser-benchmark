// Re-renders a comparison table from a stored JSONL file, read-only. Usage: npm run benchmark:analyze -- <file.jsonl>
import { readFileSync } from 'node:fs';
import { formatRunnerRegion } from '../shared/region-label.js';
import { spansMultipleRegions } from './region.js';
import { spansMultipleNavigationModels } from './providers/runner.js';
import type { RunMetadata as RunMetadataRow, Track1Row, Track2Row } from '../shared/results-schema.js';

type AnyRow = RunMetadataRow | Track1Row | Track2Row;

function pad(value: unknown, width: number): string {
  return String(value ?? 'n/a').padEnd(width);
}

/** Prints Track 1 rows without collapsing distinct runner or provider destinations. */
function renderTrack1(rows: Track1Row[]): void {
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

  // Mean RTT is a client-to-provider round trip — rows from different regions aren't comparable, so flag it.
  const regions = rows.map((r) => r.region ?? 'unknown');
  if (spansMultipleRegions(regions)) {
    console.log(
      `NOTE: this file spans ${new Set(regions).size} measurement regions (${[...new Set(regions)]
        .sort()
        .map(formatRunnerRegion)
        .join(', ')}). ` + 'Latency is client-to-provider, so compare within a region, not across the whole table.',
    );
    console.log('');
  }

  const browserlessEndpoints = rows.flatMap((row) => (row.browserlessWsEndpoint ? [row.browserlessWsEndpoint] : []));
  if (new Set(browserlessEndpoints).size > 1) {
    console.log(
      `NOTE: this file spans ${new Set(browserlessEndpoints).size} Browserless endpoints. Compare Browserless rows within one endpoint.`,
    );
    console.log('');
  }

  // Nav marks which side navigated (see NavigationModel); a 'provider' row's navigation time is self-reported
  // and excludes the client's network path, but Mean RTT is wall-clock end-to-end either way, so it stays comparable.
  const multiPageRows = rows.filter((row) => row.scenario === 'multi-page');
  if (multiPageRows.length > 0) {
    console.log(
      `NOTE: this file contains ${multiPageRows.length} multi-page session row(s). ` +
        'Those rows measure several baseline pages inside one session and are not mixed with single-page rankings.',
    );
    console.log('');
  }

  const navigationModels = rows.map((r) => r.navigationModel);
  if (spansMultipleNavigationModels(navigationModels)) {
    console.log(
      'NOTE: this file mixes navigation models (client vs provider — see the Nav column). Mean RTT stays ' +
        'comparable across both; only the session-ready/navigation split (not shown here) would not be.',
    );
    console.log('');
  }

  console.log(
    pad('Provider', 18),
    pad('Runner', 10),
    pad('Provider region', 18),
    pad('Endpoint', 39),
    pad('Stealth', 8),
    pad('Target', 22),
    pad('Antibot', 11),
    pad('Conc', 5),
    pad('Nav', 8),
    pad('Bypass', 8),
    pad('Blocked', 8),
    pad('Fail', 7),
    pad('Mean RTT', 9),
    'Cost/session',
  );
  // Grouped by both ends of the connection so different latency paths don't become interleaved.
  for (const row of [...rows].sort(
    (a, b) =>
      (a.region ?? '').localeCompare(b.region ?? '') ||
      a.provider.localeCompare(b.provider) ||
      (a.providerRegion ?? '').localeCompare(b.providerRegion ?? '') ||
      (a.browserlessWsEndpoint ?? '').localeCompare(b.browserlessWsEndpoint ?? ''),
  )) {
    console.log(
      pad(row.provider, 18),
      pad(formatRunnerRegion(row.region), 10),
      pad(row.providerRegion ?? 'provider default', 18),
      pad(row.browserlessWsEndpoint ?? '—', 39),
      pad(row.stealthTier, 8),
      pad(row.target, 22),
      pad(row.antibot ?? '—', 11),
      pad(row.concurrency, 5),
      pad(row.navigationModel, 8),
      pad(pct(row.bypassRate), 8),
      pad(pct(row.blockedRate), 8),
      pad(pct(row.failureRate), 7),
      pad(row.fullRoundTrip?.meanMs.toFixed(0), 9),
      row.cost?.costPerSessionUsd !== undefined ? `$${row.cost.costPerSessionUsd.toFixed(4)}` : 'n/a',
    );
  }
}

function renderTrack2(rows: Track2Row[]): void {
  const harnessAggregates = rows.filter(
    (r): r is Extract<Track2Row, { aggregate: 'harness' }> => r.aggregate === 'harness',
  );
  console.log(
    pad('Harness', 28),
    pad('Category', 20),
    pad('Success Rate', 14),
    pad('Avg Time (s)', 13),
    pad('Cost coverage', 14),
    'Cost/success',
  );
  for (const row of harnessAggregates) {
    const successRate = typeof row.successRate === 'number' ? `${(row.successRate * 100).toFixed(1)}%` : 'n/a';
    const avgTime = typeof row.avgExecutionTimeS === 'number' ? row.avgExecutionTimeS.toFixed(1) : undefined;
    const costPerSuccess =
      typeof row.costPerSuccessfulTaskUsd === 'number' ? `$${row.costPerSuccessfulTaskUsd.toFixed(4)}` : 'n/a';
    console.log(
      pad(row.harness, 28),
      pad(row.category, 20),
      pad(successRate, 14),
      pad(avgTime, 13),
      pad(`${(row.costCoverageRate * 100).toFixed(1)}%`, 14),
      costPerSuccess,
    );
  }

  const shapeAggregates = rows.filter((r): r is Extract<Track2Row, { aggregate: 'shape' }> => r.aggregate === 'shape');
  if (shapeAggregates.length === 0) return;
  console.log('');
  console.log('By task shape:');
  console.log(pad('Harness', 28), pad('Shape', 15), pad('Success Rate', 14), 'Trials');
  for (const row of shapeAggregates) {
    const successRate = typeof row.successRate === 'number' ? `${(row.successRate * 100).toFixed(1)}%` : 'n/a';
    console.log(pad(row.harness, 28), pad(row.shape, 15), pad(successRate, 14), row.trials);
  }
}

function main(): void {
  const path = process.argv[2];
  if (!path) {
    console.error('Usage: npm run benchmark:analyze -- <results/*.jsonl>');
    process.exit(1);
  }

  const rows = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as AnyRow);

  const header = rows.find((r): r is RunMetadataRow => (r as { type?: string }).type === 'run_metadata');
  if (!header) {
    console.error(`No run_metadata header found in ${path} — is this a results file from this suite?`);
    process.exit(1);
  }

  console.log(
    `Run: ${header.track} — ${header.timestamp} (git ${header.gitSha?.slice(0, 7) ?? 'unknown'}, node ${header.nodeVersion}, region ${header.region ?? 'unknown'})`,
  );
  console.log('');

  const dataRows = rows.filter((r) => (r as { type?: string }).type !== 'run_metadata') as (Track1Row | Track2Row)[];
  if (header.track === 'track1') renderTrack1(dataRows as Track1Row[]);
  else renderTrack2(dataRows as Track2Row[]);
}

main();
