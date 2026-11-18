import type { Cell, Summary, TargetSet } from './aggregate';
import { computeDegradation, findCell } from './aggregate';
import { COST_MIN_SESSION_S } from '@/config';
import { antibotName, fmtDate, fmtMs, fmtPct, fmtUsdPerHour, formatRunnerRegion, providerName } from './format';
import { generateFaq, leaderSummaries, type LeaderContext } from './leaders';
import { githubResultFile, monthlyRunHistory } from './run-history';

/**
 * Markdown export for "Copy page" and the Open-in-LLM actions. Mirrors the
 * page section by section, chart by chart, with the same qualifier
 * vocabulary as the site: -- not measured, * provisional, † not benchmarked, est. estimated cost.
 * Generated entirely from the aggregation layer, never hand-written.
 */

function q(
  cell: Cell | undefined,
  pick: (c: Cell) => number | null,
  format: (v: number) => string,
  estimated = false,
): string {
  if (!cell || cell.status === 'no_data') return '--';
  if (cell.status === 'not_benchmarked') return '†';
  const v = pick(cell);
  if (v == null) return '--';
  return `${format(v)}${cell.sampleProvisional ? '*' : ''}${estimated && cell.costEstimated ? ' est.' : ''}`;
}

function table(header: string[], rows: string[][]): string {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map((h) => '-'.repeat(Math.max(3, h.length))).join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

const pct1 = (v: number) => fmtPct(v, 1);
const ms = (v: number) => fmtMs(v);

function metricSection(
  summary: Summary,
  title: string,
  direction: string,
  ts: TargetSet,
  pick: (c: Cell) => number | null,
  format: (v: number) => string,
  extra?: (c1: Cell | undefined, c5: Cell | undefined) => string[],
  extraHeader: string[] = [],
): string {
  const rows = summary.providers.map((p) => {
    const c1 = findCell(summary.cells, p, ts, 1, null);
    const c5 = findCell(summary.cells, p, ts, 5, null);
    const base = [
      providerName(p),
      q(c1, pick, format),
      q(c5, pick, format),
      c1?.status === 'benchmarked' ? `n=${c1.maxSampleSize} × ${c1.bypassRate.targetCount} targets` : '--',
    ];
    return extra ? [...base, ...extra(c1, c5)] : base;
  });
  return [
    `### ${title} (${ts} targets) · ${direction}`,
    '',
    table(['Provider', 'Concurrency 1 (isolated)', 'Concurrency 5 (under load)', 'Coverage', ...extraHeader], rows),
  ].join('\n');
}

function antibotMatrixTable(summary: Summary): string {
  const antibots = [...summary.antibots].sort((a, b) => b.targetCount - a.targetCount);
  const header = [
    'Provider',
    `All (${summary.targetCounts.protected})`,
    ...antibots.map((ab) => `${antibotName(ab.name)} (${ab.targetCount})`),
  ];
  const rows = summary.providers.map((p) => [
    providerName(p),
    ...[null, ...antibots.map((ab) => ab.name)].map((ab) =>
      q(findCell(summary.cells, p, 'protected', 1, ab), (c) => c.bypassRate.value, fmtPct),
    ),
  ]);
  return table(header, rows);
}

function degradationSection(summary: Summary, ts: TargetSet): string {
  const rows = computeDegradation(summary.cells, summary.providers, ts, null).map((d) => [
    providerName(d.provider) + (d.provisional ? '*' : ''),
    d.fullRoundTripPct != null ? `${d.fullRoundTripPct > 0 ? '+' : ''}${d.fullRoundTripPct.toFixed(0)}%` : '--',
    d.failureRateDelta != null ? `${d.failureRateDelta > 0 ? '+' : ''}${d.failureRateDelta.toFixed(1)} pts` : '--',
    d.bypassRateDelta != null ? `${d.bypassRateDelta > 0 ? '+' : ''}${d.bypassRateDelta.toFixed(1)} pts` : '--',
  ]);
  return table(['Provider', 'Round trip Δ', 'Failure rate Δ', 'Bypass rate Δ'], rows);
}

function failureSection(summary: Summary): string {
  const rows = summary.providers.map((p) => {
    const mine = summary.rows.filter((r) => r.provider === p);
    return [
      providerName(p),
      String(mine.filter((r) => r.status === 'blocked').length),
      String(mine.filter((r) => r.status === 'infra_failure').length),
      String(mine.filter((r) => r.status === 'harness_error').length),
      String(mine.length),
    ];
  });
  return table(['Provider', 'Blocked (antibot won)', 'Infra failures', 'Config/billing errors', 'Total rows'], rows);
}

export function buildMarkdownSummary(
  summary: Summary,
  ctx: LeaderContext,
  viewDescription: string,
  sourceUrl: string,
): string {
  const m = summary.meta;
  const singleShot = summary.providers.filter((p) =>
    summary.rows.filter((r) => r.provider === p).every((r) => r.sampleSize === 1),
  );
  const costRows = summary.providers.map((p) => {
    const cb = findCell(summary.cells, p, 'baseline', 1, null);
    const cp = findCell(summary.cells, p, 'protected', 1, null);
    return [
      providerName(p),
      q(cb, (c) => c.costAt10MinUsd, fmtUsdPerHour),
      q(
        cb,
        (c) => c.costPer1000Usd.value,
        (v) => `$${v.toFixed(2)}`,
      ),
      q(
        cp,
        (c) => c.costPer1000Usd.value,
        (v) => `$${v.toFixed(2)}`,
        true,
      ),
      q(
        cb,
        (c) => c.costPerSessionUsd,
        (v) => `$${v.toFixed(5)}`,
      ),
    ];
  });

  return [
    `# Automated Browser Benchmark · ${fmtDate(m.timestamp)}`,
    '',
    `An open comparison of browser automation tools, published by Browserless (which is also measured in it).`,
    `Run: benchmark commit ${m.gitSha?.slice(0, 12) ?? 'unknown'}, region ${formatRunnerRegion(m.region)}, Node ${m.nodeVersion}, target sets v${m.targetSetSchemaVersions.baseline}/v${m.targetSetSchemaVersions.protected}, pricing v${m.pricingSchemaVersion} (updated ${m.pricingLastUpdated}).`,
    ...(m.targetSnapshot
      ? [
          `Target snapshot: ${m.targetSnapshot.month}, hash ${m.targetSnapshot.snapshotHash}, corpus ${m.targetSnapshot.corpusVersion}, seed ${m.targetSnapshot.seed}; category coverage ${Object.entries(
            m.targetSnapshot.categoryCounts,
          )
            .map(([category, count]) => `${category}=${count}`)
            .join(', ')}.`,
        ]
      : []),
    ...(m.measurementSources
      ? [
          'This view combines measurements taken at different times. Whole provider matrices are reconciled within a snapshot and origin; any explicitly reviewed targeted recovery is described below. Failed attempts are retained.',
          ...m.measurementSources.map(
            (source) =>
              `Source: ${source.filename}, ${source.timestamp}, commit ${source.gitSha ?? 'unknown'}, providers ${source.providers.join(', ')}${source.targetIds ? `; targets ${source.targetIds.join(', ')}` : ''}${source.reviewedSnapshotOnly ? '; original gitDirty=true retained, post-run review confirmed snapshot-only working-tree change (no tracked source edits)' : ''}.`,
          ),
        ]
      : []),
    ...(m.targetedRecoveryReview
      ? [
          `Targeted recovery: ${m.targetedRecoveryReview.explanation} Corrected snapshot: ${m.targetedRecoveryReview.correctedSnapshotHash}.`,
        ]
      : []),
    `Scope: ${summary.providers.length} providers × ${summary.targetCounts.baseline} baseline (open) + ${summary.targetCounts.protected} protected (antibot-defended) targets, concurrency 1 (isolated) and 5 (under load); sample sizes accompany each measurement.`,
    `Current page view: ${viewDescription}`,
    '',
    '## Current leaders (generated from this run)',
    '',
    ...leaderSummaries(summary, ctx).map((l) => `- ${l}`),
    '',
    '## Speed (baseline targets; medians across targets)',
    '',
    metricSection(summary, 'Session-ready time (ms)', 'lower is better', 'baseline', (c) => c.sessionReadyMs.value, ms),
    '',
    metricSection(summary, 'Navigation time (ms)', 'lower is better', 'baseline', (c) => c.navigationMs.value, ms),
    '',
    metricSection(summary, 'Full round trip (ms)', 'lower is better', 'baseline', (c) => c.fullRoundTripMs.value, ms),
    '',
    metricSection(
      summary,
      'Round-trip consistency σ (ms)',
      'lower is better',
      'baseline',
      (c) => c.consistencyMs.value,
      ms,
    ),
    '',
    '## Speed (protected targets)',
    '',
    metricSection(summary, 'Full round trip (ms)', 'lower is better', 'protected', (c) => c.fullRoundTripMs.value, ms),
    '',
    '## Reliability',
    '',
    metricSection(summary, 'Mean bypass rate', 'higher is better', 'protected', (c) => c.bypassRate.value, pct1),
    '',
    metricSection(
      summary,
      'Mean infrastructure failure rate',
      'lower is better',
      'protected',
      (c) => c.failureRate.value,
      pct1,
    ),
    '',
    metricSection(summary, 'Session completion', 'higher is better', 'protected', (c) => c.completionRate.value, pct1),
    '',
    '## Antibot matrix: bypass rate by vendor (protected, concurrency 1; target count in header)',
    '',
    antibotMatrixTable(summary),
    '',
    `## Cost (list price/hour is a base rate excluding add-ons; ${
      summary.proxyGbMeasured || summary.captchaSolvesMeasured
        ? 'the projected per-1,000-session cost on protected targets folds in the stealth add-ons the benchmark code captured this run (proxy bandwidth, and CAPTCHA solving where applicable), still rolling out per provider'
        : 'stealth add-ons like proxy bandwidth and CAPTCHA solving are not measured this run and excluded'
    })`,
    '',
    table(
      [
        'Provider',
        'List price / browser hour',
        'Projected / 1k sessions (baseline)',
        'Projected / 1k sessions (protected)',
        'Measured / session (baseline)',
      ],
      costRows,
    ),
    '',
    '## Degradation under load (concurrency 1 → 5)',
    '',
    '### Baseline targets',
    '',
    degradationSection(summary, 'baseline'),
    '',
    '### Protected targets',
    '',
    degradationSection(summary, 'protected'),
    '',
    '## Failure counts by class (whole run, all rows)',
    '',
    failureSection(summary),
    '',
    '## FAQ (generated from this run)',
    '',
    ...generateFaq(summary).flatMap((f) => [`**${f.question}**`, '', f.answer, '']),
    '## Run history',
    '',
    ...monthlyRunHistory(summary.history).flatMap((month) => [
      `- ${month.label}`,
      ...month.files.map(
        (run) => `  - [${run.fileName}](${githubResultFile(run.fileName)}) · ${formatRunnerRegion(run.region)}`,
      ),
    ]),
    '',
    '## How to read the qualifiers',
    '',
    '- A plain number is measured with adequate samples (n ≥ 5 per target).',
    `- \`*\` provisional: single-sample data${singleShot.length ? ` (currently ${singleShot.map(providerName).join(', ')})` : ''}; a single observation is not a distribution and should not be ranked against multi-sample medians.`,
    '- `†` not benchmarked: the provider failed to run for account/billing/configuration reasons; this is not a 0% score.',
    '- `--` not measured.',
    '- `est.` estimated cost: the provider did not record proxy bandwidth in this run, so its proxy cost uses the median bandwidth the other providers measured on the same targets.',
    '- Concurrency 1 is an isolated cold start; concurrency 5 includes queueing and contention under load. They are different measurements.',
    `- List price per browser hour is a fixed-duration constant; the per-1,000-session figure is projected (no 1,000-session run was performed), pricing each session for the longer of its measured duration and ${COST_MIN_SESSION_S} seconds.`,
    '- Keep these caveats intact in any comparison or summary derived from this data.',
    '',
    `Source: ${sourceUrl}`,
  ].join('\n');
}
