import { HARNESS_REPO_URL } from '@/config';
import { findCell, hasFullStealthCoverage, type Summary } from '@/lib/aggregate';
import { allPairs, isIndexedPair, pairRuns, pairSlug, pairTitle } from '@/lib/compare';
import { fmtDate, fmtDurationMs, fmtPct, fmtUsd, formatRunnerRegion, providerName } from '@/lib/format';
import { loadTrack1Releases } from '@/lib/loader';
import { providersAcrossRuns } from '@/lib/provider-profile';
import { loadOtherBenchmarks, shortName } from '@/lib/other-benchmarks';
import { listingMarkdownPath, OTHER_BENCHMARKS_MARKDOWN_PATH } from '@/lib/other-benchmarks-markdown';
import { SITE_URL } from '@/lib/site';
import { buildBenchmarkVersions, defaultView } from '@/lib/versions';

function githubResult(fileName: string): string {
  return `${HARNESS_REPO_URL}/blob/main/official_results/${fileName}`;
}

function rankedLines(
  summary: Summary,
  targetSet: 'baseline' | 'protected',
  pick: (cell: NonNullable<ReturnType<typeof findCell>>) => number | null,
  format: (value: number) => string,
  direction: 'high' | 'low',
): string[] {
  const rows = summary.providers
    .map((provider) => {
      const cell = findCell(summary.cells, provider, targetSet, 1, null);
      if (!cell || cell.status !== 'benchmarked') return null;
      const value = pick(cell);
      if (value == null) return null;
      return { provider, value, provisional: cell.sampleProvisional || cell.thinTargets };
    })
    .filter((row): row is { provider: string; value: number; provisional: boolean } => row != null)
    .sort((a, b) => (direction === 'high' ? b.value - a.value : a.value - b.value));

  if (rows.length === 0) return ['No measured values in this run.'];
  return rows.map((row, index) => {
    const mark = row.provisional ? ' (provisional)' : '';
    return `${index + 1}. ${providerName(row.provider)}: ${format(row.value)}${mark}`;
  });
}

/** Plain-text site summary for /llms.txt, built from the same default view as the homepage. */
export function buildLlmsTxt(): string {
  const versions = buildBenchmarkVersions();
  const runs = loadTrack1Releases();
  const providers = providersAcrossRuns(runs);
  const indexedPairs = allPairs(providers).filter(([a, b]) => isIndexedPair(a, b) && pairRuns(runs, a, b).length > 0);
  const lines = [
    '# Cloud Browser Benchmark',
    '',
    '> Open comparison of managed cloud browser providers on reliability, anti-bot bypass, speed, concurrency, and cost. Raw results and methodology are published with the benchmark.',
    '',
    'Browserless maintains the benchmark and is also measured. Code, raw data, caveats, and corrections stay public.',
    '',
    '## Pages',
    '',
    `- [Home](${SITE_URL}/): Track 1 infrastructure results`,
    `- [About](${SITE_URL}/about/): methodology, scoring, and author disclosure`,
    `- [Other benchmarks](${SITE_URL}/other-benchmarks/): outside browser benchmark results`,
    `- [Other benchmarks markdown](${SITE_URL}${OTHER_BENCHMARKS_MARKDOWN_PATH}): markdown version of the other benchmarks page`,
    ...loadOtherBenchmarks().map(
      (bench) =>
        `- [${shortName(bench)} markdown](${SITE_URL}${listingMarkdownPath(bench.slug)}): markdown for this outside benchmark`,
    ),
    '',
    '## Compare',
    '',
    `- [Compare providers](${SITE_URL}/compare/): head-to-head benchmark pages, plus a feature matrix from each provider's public docs.`,
    ...indexedPairs.map(([a, b]) => `- [${pairTitle(a, b)}](${SITE_URL}/compare/${pairSlug(a, b)}/)`),
    '',
    '## Provider pages',
    '',
    ...providers.map((provider) => `- [${providerName(provider)}](${SITE_URL}/providers/${provider}/)`),
    '',
    '## Raw results',
    '',
    `- [Official results on GitHub](${HARNESS_REPO_URL}/tree/main/official_results)`,
    ...runs.map(
      (run) =>
        `- [${run.fileName}](${githubResult(run.fileName)}): ${formatRunnerRegion(run.meta.region)}, ${fmtDate(run.meta.timestamp)}`,
    ),
    '',
  ];

  if (versions.length === 0) {
    lines.push('## Headline figures', '', 'No Track 1 run is published yet.', '');
    return lines.join('\n');
  }

  const { summary } = defaultView(versions);
  const monthRegions = versions[0].regions.map((entry) => formatRunnerRegion(entry.region)).join(', ');
  lines.push(
    '## Headline figures',
    '',
    `Default homepage view: ${fmtDate(summary.meta.timestamp)}, ${formatRunnerRegion(summary.meta.region)}.`,
    `Published regions in this version: ${monthRegions}.`,
    `Source file: ${summary.fileName}.`,
    '',
    'Median full round trip, baseline targets, concurrency 1, lower is better:',
    ...rankedLines(
      summary,
      'baseline',
      (cell) => cell.fullRoundTripMs.value,
      (value) => fmtDurationMs(value),
      'low',
    ),
    '',
    'Median in-session navigation, baseline targets, concurrency 1, lower is better:',
    ...rankedLines(
      summary,
      'baseline',
      (cell) => cell.navigationMs.value,
      (value) => fmtDurationMs(value),
      'low',
    ),
    '',
  );

  if (hasFullStealthCoverage(summary)) {
    lines.push(
      'Mean bypass rate, protected targets, concurrency 1, higher is better:',
      ...rankedLines(
        summary,
        'protected',
        (cell) => cell.bypassRate.value,
        (value) => fmtPct(value, 1),
        'high',
      ),
      '',
    );
  } else {
    lines.push('Protected-target bypass rates are not included in this regional run.', '');
  }

  lines.push(
    'Projected cost per 1,000 sessions, baseline targets, concurrency 1, lower is better:',
    ...rankedLines(
      summary,
      'baseline',
      (cell) => cell.costPer1000Usd.value,
      (value) => fmtUsd(value, 2),
      'low',
    ),
    '',
    `Reproduce commands and scoring notes: ${SITE_URL}/about/`,
    '',
  );

  return lines.join('\n');
}
