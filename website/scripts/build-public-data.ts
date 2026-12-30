import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RESULTS_DIR,
  loadPricing,
  loadTrack2Runs,
  loadTrackRuns,
  loadTrack1Releases,
  preferredTrack1Run,
} from '../src/lib/loader';
import { buildRegionalSummary, historyEntry, findCell, type Summary, type TargetSet } from '../src/lib/aggregate';
import { COST_MIN_SESSION_S } from '../src/config';
import { pairRedirects } from '../src/lib/compare';
import { providersAcrossRuns } from '../src/lib/provider-profile';
import { fmtDate } from '../src/lib/format';
import { rowsDataPath, summaryDataPath, withoutRows } from '../src/lib/summary-data';
import { buildBenchmarkVersions } from '../src/lib/versions';
import { loadOtherBenchmarks } from '../src/lib/other-benchmarks';
import { buildOtherBenchmarksMarkdown, listingMarkdownDocuments } from '../src/lib/other-benchmarks-markdown';

/**
 * Prebuild step: emit static data artifacts consumed as plain files.
 *  - public/api/results.json   full precomputed summary (typed)
 *  - public/api/table.csv      full results table, one row per provider × target set
 *  - public/api/runs/<file>    raw JSONL copies, linked from every chart
 *  - public/api/views/<month>-<region>.json
 *                              one homepage view each, without rows; the
 *                              homepage inlines its default view and fetches
 *                              the others when selected
 *  - public/api/rows/<month>-<region>.json
 *                              that view's per-target rows, fetched only when
 *                              the row detail or failure explorer needs them
 *  - public/_redirects         Netlify 301s from each /compare/<b>-vs-<a>/ to
 *                              the pair's canonical /compare/<a>-vs-<b>/
 *
 * Runs as the first step of `npm run website:build`.
 */

const OUT = fileURLToPath(new URL('../public/api/', import.meta.url));
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));

function csvEscape(v: string | number | null): string {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function qualifier(cell: { status: string; sampleProvisional: boolean; costEstimated: boolean }): string {
  if (cell.status === 'not_benchmarked') return '†';
  if (cell.status === 'no_data') return '--';
  return [cell.sampleProvisional ? '*' : '', cell.costEstimated ? 'est.' : ''].filter(Boolean).join(' ');
}

function buildCsv(summary: Summary): string {
  const header = [
    'provider',
    'target_set',
    'qualifier',
    'status',
    'targets',
    'samples_per_target_max',
    'bypass_rate',
    'failure_rate',
    'completion_rate',
    'session_ready_median_ms',
    'navigation_median_ms',
    'full_round_trip_median_ms',
    'consistency_stddev_ms',
    'cost_at_10min_usd',
    'cost_per_1000_sessions_usd',
    'round_trip_delta_at_c5_pct',
    'browser_version',
  ];
  const lines = [header.join(',')];
  for (const provider of summary.providers) {
    for (const targetSet of ['baseline', 'protected'] as TargetSet[]) {
      const c1 = findCell(summary.cells, provider, targetSet, 1, null);
      const c5 = findCell(summary.cells, provider, targetSet, 5, null);
      if (!c1) continue;
      const frtDelta =
        c1.fullRoundTripMs.value != null && c5?.fullRoundTripMs.value != null && c1.fullRoundTripMs.value > 0
          ? (((c5.fullRoundTripMs.value - c1.fullRoundTripMs.value) / c1.fullRoundTripMs.value) * 100).toFixed(1)
          : null;
      lines.push(
        [
          provider,
          targetSet,
          qualifier(c1),
          c1.status,
          c1.bypassRate.targetCount || '',
          c1.maxSampleSize || '',
          c1.bypassRate.value?.toFixed(4) ?? '',
          c1.failureRate.value?.toFixed(4) ?? '',
          c1.completionRate.value?.toFixed(4) ?? '',
          c1.sessionReadyMs.value?.toFixed(0) ?? '',
          c1.navigationMs.value?.toFixed(0) ?? '',
          c1.fullRoundTripMs.value?.toFixed(0) ?? '',
          c1.consistencyMs.value?.toFixed(0) ?? '',
          c1.costAt10MinUsd ?? '',
          c1.costPer1000Usd.value?.toFixed(4) ?? '',
          frtDelta ?? '',
          c1.browserVersion ?? '',
        ]
          .map(csvEscape)
          .join(','),
      );
    }
  }
  lines.push('');
  lines.push(
    `# Latency/reliability columns are concurrency 1 (isolated); delta column is the change at concurrency 5.`,
  );
  lines.push(
    `# Qualifiers: * provisional (single sample), † not benchmarked (configuration issue), est. cost uses peer-estimated proxy bandwidth, blank = measured.`,
  );
  lines.push(
    `# cost_per_1000_sessions_usd prices each session for at least ${COST_MIN_SESSION_S} seconds and includes measured proxy bandwidth and CAPTCHA solves; cost_at_10min_usd is the list browser rate for 10 minutes, without per-session fees or add-ons.`,
  );
  return lines.join('\n');
}

const runs = loadTrackRuns('track1');
const track2Runs = loadTrack2Runs();
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'runs'), { recursive: true });
fs.writeFileSync(
  path.join(OUT, 'agents.json'),
  JSON.stringify(
    track2Runs.map((run) => ({
      metadata: run.meta,
      harnesses: run.rows.filter((row) => row.aggregate === 'harness'),
      shapes: run.rows.filter((row) => row.aggregate === 'shape'),
      fileName: run.fileName,
    })),
  ),
);

// Compare pages are generated in one order per pair; the reverse order redirects to it.
fs.writeFileSync(
  path.join(OUT, '..', '_redirects'),
  pairRedirects(providersAcrossRuns(loadTrack1Releases()))
    .flatMap(({ from, to }) => [`${from} ${to} 301`, `${from.replace(/\/$/, '')} ${to} 301`])
    .map((line) => `${line}\n`)
    .join(''),
);

function writeOtherBenchmarkMarkdown(): number {
  const otherBenchmarks = loadOtherBenchmarks();
  fs.writeFileSync(path.join(PUBLIC, 'other-benchmarks.md'), buildOtherBenchmarksMarkdown(otherBenchmarks));
  fs.mkdirSync(path.join(PUBLIC, 'other-benchmarks'), { recursive: true });
  for (const doc of listingMarkdownDocuments(otherBenchmarks)) {
    fs.writeFileSync(path.join(PUBLIC, 'other-benchmarks', `${doc.slug}.md`), doc.markdown);
  }
  return otherBenchmarks.length + 1;
}

if (runs.length === 0) {
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ status: 'pending' }));
  fs.writeFileSync(path.join(OUT, 'table.csv'), 'status\npending\n');
  const markdownFiles = writeOtherBenchmarkMarkdown();
  console.log(
    `Wrote pending public API artifacts; no Track 1 run is published yet. Wrote ${markdownFiles} other-benchmark markdown file(s).`,
  );
  process.exit(0);
}

const releases = loadTrack1Releases();
const summary = {
  ...buildRegionalSummary(preferredTrack1Run(releases)!, releases, loadPricing()),
  history: runs.map(historyEntry),
};
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(summary));
fs.writeFileSync(path.join(OUT, 'table.csv'), buildCsv(summary));

const versions = buildBenchmarkVersions();
let summaryFiles = 0;
for (const version of versions) {
  for (const { region, summary: view } of version.regions) {
    for (const [publicPath, data] of [
      [summaryDataPath(version.id, region), withoutRows(view)],
      [rowsDataPath(version.id, region), view.rows],
    ] as const) {
      const file = path.join(OUT, '..', publicPath);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data));
    }
    summaryFiles++;
  }
}

// Raw JSONL copies. This is the only other place a data path appears, and it
// goes through the same loader-configured directory.
for (const run of runs) {
  fs.copyFileSync(path.join(RESULTS_DIR, run.fileName), path.join(OUT, 'runs', run.fileName));
}
for (const run of track2Runs) {
  fs.copyFileSync(path.join(RESULTS_DIR, run.fileName), path.join(OUT, 'runs', run.fileName));
}

const markdownFiles = writeOtherBenchmarkMarkdown();

console.log(
  `Wrote public/api/results.json (${summary.rows.length} rows, ${summary.cells.length} cells, run of ${fmtDate(summary.meta.timestamp)}), agents.json, table.csv, ${summaryFiles} view summaries, ${runs.length + track2Runs.length} raw run file(s), and ${markdownFiles} other-benchmark markdown file(s).`,
);
