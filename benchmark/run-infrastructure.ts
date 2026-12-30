// Track 1 CLI entry point — fans out provider x stealth x target x concurrency, times each cell, prices it, reports a row.
import { parseArgs } from 'node:util';
import { isatty } from 'node:tty';
import {
  computeCost,
  proxyCostUnknown,
  runMultiPageSession,
  runSingleIteration,
  summarize,
  type IterationResult,
  type PricingEntry,
} from './providers/runner.js';
import { summarizeMultiPage, type MultiPageSessionResult } from './providers/multi-page.js';
import { TARGET_SET_SCHEMA_VERSIONS, targetCatalogFromSnapshot, type TargetSetName } from './providers/targets.js';
import { providers } from './providers/index.js';
import { BROWSERLESS_RECOVERY_POLICY } from './providers/browserless.js';
import { resolveRegion, UNKNOWN_REGION } from './region.js';
import { createResultsWriter } from './results.js';
import { browserlessWsEndpointIdentity } from './browserless-endpoint.js';
import { createMultiProgress, createCollapsingLog, type Progress, type CollapsingLog } from './progress.js';
import { buildInfrastructureRunPlan, type InfrastructureCell, type InfrastructureSkip } from './infrastructure-plan.js';
import pricing from './pricing.json' with { type: 'json' };
import type { Track1Row } from '../shared/results-schema.js';
import { checkTargetHealth, type TargetHealth } from './target-health.js';
import { readMonthlySnapshot } from './corpus/snapshot.js';

// --provider <known name> (repeatable), --stealth <none|full>, --concurrency <1|5>
// --n <count>          iterations per cell (not concurrency — --concurrency controls simultaneity). Default
//                      10: at 30, a full run pushed Notte to 148% of its monthly credits and Browserbase past
//                      its included proxy GB (BUDGET.md). Must be a positive integer and at least an explicitly
//                      selected concurrency; default concurrency levels above it are skipped. Pass --n 30
//                      explicitly for percentile resolution.
// --targets <baseline|protected>  which target set to use; omit to pair each stealth tier with its default
//                      (none -> baseline, full -> protected). Set explicitly for a control cell, e.g.
//                      `--stealth none --targets protected` to see if the page needs stealth at all.
// --target <known id>  (repeatable) narrows to specific targets within the applicable selected set(s).
// --snapshot <path>    immutable monthly snapshot replacing the protected target set. The same file must be
//                      supplied to every region and retry in a published run.
// --scenario <single-page|multi-page|both>
//                      single-page is the historical default: one session per target. multi-page opens one
//                      session and visits 3 to 5 baseline pages in order. both writes both row types.
// --pages-per-session <3|4|5>  multi-page session length. Default 4.
const args = parseArgs({
  options: {
    provider: { type: 'string', multiple: true },
    stealth: { type: 'string' },
    concurrency: { type: 'string' },
    n: { type: 'string', default: '10' },
    targets: { type: 'string' },
    target: { type: 'string', multiple: true },
    snapshot: { type: 'string' },
    scenario: { type: 'string' },
    'pages-per-session': { type: 'string' },
    'target-health-preflight': { type: 'boolean', default: false },
  },
});

const monthlySnapshot = args.values.snapshot ? await readMonthlySnapshot(args.values.snapshot) : undefined;
const targetCatalog = monthlySnapshot ? targetCatalogFromSnapshot(monthlySnapshot) : undefined;
const plan = buildInfrastructureRunPlan(args.values, providers, process.env, targetCatalog);
const { selectedProviders, sampleSize, explicitTargetSet, scenarios, pagesPerSession } = plan;
const region = resolveRegion();
// Resolve before opening any paid session so an invalid provider-region value fails the whole run up front.
const providerRegions = new Map(selectedProviders.map((provider) => [provider.name, provider.providerRegion?.()]));
const configuredProviderRegions = Object.fromEntries(
  [...providerRegions].filter((entry): entry is [string, string] => entry[1] !== undefined),
);
const browserlessWsEndpoint = plan.cells.some(({ provider }) => provider.name === 'browserless')
  ? browserlessWsEndpointIdentity()
  : undefined;

const targetHealth: TargetHealth[] | undefined = args.values['target-health-preflight'] ? [] : undefined;
if (targetHealth) {
  const targets = new Map(plan.cells.map(({ target }) => [target.id, target]));
  console.error(`Target-health preflight: ${targets.size} direct HTTP probes (10s limit each; advisory only).`);
  for (const target of targets.values()) {
    const health = await checkTargetHealth(target);
    targetHealth.push(health);
    if (health.outcome !== 'assertion-present') {
      console.error(
        `WARNING: target-health ${target.id}: ${health.outcome}` +
          (health.status === undefined ? '' : ` (HTTP ${health.status})`) +
          ' — possible stale assertion, blocked response, or client-rendered content; target remains in scoring.',
      );
    }
  }
}

const resultsWriter = createResultsWriter<Track1Row>('track1', {
  ...(plan.cells.some(({ provider, stealth }) => provider.name === 'browserless' && stealth === 'full')
    ? { browserlessRecoveryPolicy: BROWSERLESS_RECOVERY_POLICY }
    : {}),
  targetSetSchemaVersions: {
    ...TARGET_SET_SCHEMA_VERSIONS,
    ...(monthlySnapshot ? { protected: monthlySnapshot.schemaVersion } : {}),
  },
  targetSetOverride: explicitTargetSet ?? null,
  pricingSchemaVersion: (pricing as unknown as { schema_version: number }).schema_version,
  pricingLastUpdated: (pricing as unknown as { last_updated: string }).last_updated,
  sampleSize,
  scenario: scenarios.length === 2 ? 'both' : scenarios[0],
  ...(scenarios.includes('multi-page') ? { pagesPerSession } : {}),
  ...(monthlySnapshot
    ? {
        targetSnapshot: {
          month: monthlySnapshot.month,
          seed: monthlySnapshot.seed,
          snapshotHash: monthlySnapshot.snapshotHash,
          corpusVersion: monthlySnapshot.corpusVersion,
          taxonomyHash: monthlySnapshot.taxonomyHash,
          samplerVersion: monthlySnapshot.samplerVersion,
          perCategory: monthlySnapshot.perCategory,
          categoryCounts: monthlySnapshot.categoryCounts,
          targetIds: monthlySnapshot.targets.map(({ id }) => id),
        },
      }
    : {}),
  ...(Object.keys(configuredProviderRegions).length ? { providerRegions: configuredProviderRegions } : {}),
  browserlessWsEndpoint,
  targetHealth,
});

let rowsWritten = 0;

// Echoed to stdout only when something is actually consuming it (`> rows.jsonl`, `| jq`). On a terminal the
// rows are already on disk at resultsWriter.path, so printing them there just buries the progress bars under a
// wall of JSON — one row per cell, each one scrolling the block.
function reportRow(row: Track1Row) {
  if (!isatty(process.stdout.fd)) console.log(JSON.stringify(row));
  resultsWriter.writeRow(row);
  rowsWritten += 1;
}

// Track 1 spend is metered dollars, not a hard-blockable monthly allocation — but the target dimension multiplies
// the matrix size, and protected targets' proxy bandwidth dominates the bill. Print the size so it's a decision, not a surprise.
function reportPlannedMatrix(cells: number, setsUsed: Set<TargetSetName>): void {
  console.error(
    `Planned matrix: ${cells} cells x ${sampleSize} iterations = ${cells * sampleSize} sessions ` +
      `(target sets: ${[...setsUsed].join(', ')}, scenario: ${scenarios.join('+')}, region: ${region}).`,
  );
  if (region === UNKNOWN_REGION) {
    console.error(
      `  BENCHMARK_REGION is unset, so every row records region "${UNKNOWN_REGION}". Latency here is a ` +
        "client-to-provider round trip, so results from an unlabelled origin can't be compared against " +
        "another region's later — set it (e.g. BENCHMARK_REGION=us-east) before a run worth keeping.",
    );
  }
  if (setsUsed.has('protected')) {
    console.error(
      '  Protected targets consume real proxy bandwidth, billed per GB — measured via CDP and included in ' +
        "the reported cost for most providers (proxyGbMeasured: true), except browserless's full-stealth " +
        'path (BQL/BAP has no CDP session to measure from), whose rows report cost: null. Either way, this ' +
        'is real spend against the account regardless of whether a given row reports it — narrow with ' +
        '--provider/--target/--n before a full run.',
    );
  }
}

// Sequential within a provider (a provider's own --concurrency levels and session-creation rate limits
// already gate how much it can take at once); providers hit entirely separate vendor accounts, so running
// them concurrently (see main()) is safe — same reasoning run-agentic.ts already applies to harnesses.
// progress is this provider's own row in the multi-bar block built in main() — calling its methods from
// several concurrent runProvider() calls at once is safe because none of them await anything internally.
async function runProvider(
  provider: (typeof providers)[number],
  cells: InfrastructureCell[],
  progress: Progress,
  skips: CollapsingLog,
  planningSkips: InfrastructureSkip[],
): Promise<void> {
  for (const skip of planningSkips) progress.log(skip.message);

  // Planning exclusions are known up front; runtime failures join their count as cells finish.
  let skippedCells = planningSkips.reduce((sum, skip) => sum + skip.cellCount, 0);
  const withSkipCount = (label: string) => (skippedCells > 0 ? `${label} — ${skippedCells} skipped` : label);

  for (const { stealth, setName, target, targets, concurrency, scenario } of cells) {
    const cellLabel = `scenario=${scenario} stealth=${stealth} target=${target.id} concurrency=${concurrency}`;
    progress.update(withSkipCount(`${cellLabel}: iteration 0/${sampleSize}`));
    const batches = Math.ceil(sampleSize / concurrency);
    let landed = 0;
    const markLanded = () => {
      landed += 1;
      progress.update(withSkipCount(`${cellLabel}: iteration ${landed}/${sampleSize}`));
    };

    if (scenario === 'multi-page') {
      const results: MultiPageSessionResult[] = [];
      for (let i = 0; i < batches; i++) {
        const batchSize = Math.min(concurrency, sampleSize - results.length);
        const batch = await Promise.allSettled(
          Array.from({ length: batchSize }, () =>
            runMultiPageSession(provider, { stealth, targets }).then((result) => {
              markLanded();
              return result;
            }),
          ),
        );
        const rejected = batch.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (rejected) throw rejected.reason;
        results.push(...batch.map((r) => (r as PromiseFulfilledResult<MultiPageSessionResult>).value));
      }

      const summary = summarizeMultiPage(results, concurrency);
      if (summary.allFailed) {
        skippedCells += 1;
        skips.note(
          'no iteration reached content, no timing data',
          `SKIP: ${provider.name} @ stealth=${stealth} target=${target.id} concurrency=${concurrency}: ` +
            `0/${summary.sampleSize} sessions reached content, no timing data. ` +
            `First error: ${summary.sampleErrorMessage}`,
        );
      }

      const entry = (pricing as unknown as { providers: Record<string, PricingEntry> }).providers[provider.name];
      const measuredProxyGb = summary.proxyBytesTransferred !== null ? summary.proxyBytesTransferred / 1e9 : 0;
      const cost =
        entry && summary.fullRoundTrip && !proxyCostUnknown(entry, stealth, summary.proxyBytesTransferred)
          ? computeCost(provider.name, entry, stealth, summary.fullRoundTrip.meanMs, measuredProxyGb, 0)
          : null;

      reportRow({
        provider: provider.name,
        stealthTier: stealth,
        region,
        providerRegion: providerRegions.get(provider.name),
        browserlessWsEndpoint: provider.name === 'browserless' ? browserlessWsEndpoint : undefined,
        targetSet: setName,
        target: target.id,
        url: targets[0].url,
        concurrency,
        scenario: 'multi-page',
        pagesPerSession: targets.length,
        pageTargets: targets.map((item) => item.id),
        ...summary,
        cost,
        proxyGbMeasured: summary.proxyBytesTransferred !== null,
        captchaSolvesMeasured: false,
      });
      progress.complete();
      continue;
    }

    const results: IterationResult[] = [];
    // Ticks per iteration, not per batch: at concurrency 5, a batch is 5 iterations landing at once,
    // so waiting for the whole batch to update the label would freeze it for as long as the slowest of
    // the 5 takes, even though the other 4 already finished.
    for (let i = 0; i < batches; i++) {
      const batchSize = Math.min(concurrency, sampleSize - results.length);
      const runIteration = provider.runIteration ?? ((opts) => runSingleIteration(provider, opts));
      // allSettled, not all: runSingleIteration already catches its own failures into IterationResult
      // fields, but a provider's custom runIteration could still throw unexpectedly — Promise.all would
      // reject this cell (and this whole provider, since main() awaits it) while its sibling iterations
      // in the same batch keep running unobserved in the background. Wait for all of them, then rethrow.
      const batch = await Promise.allSettled(
        Array.from({ length: batchSize }, () =>
          runIteration({ stealth, target }).then((result) => {
            markLanded();
            return result;
          }),
        ),
      );
      const rejected = batch.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (rejected) throw rejected.reason;
      results.push(...batch.map((r) => (r as PromiseFulfilledResult<IterationResult>).value));
    }

    const summary = summarize(results, concurrency);

    if (summary.allFailed) {
      skippedCells += 1;
      skips.note(
        'no iteration reached content, no timing data',
        `SKIP: ${provider.name} @ stealth=${stealth} target=${target.id} concurrency=${concurrency} — ` +
          `0/${summary.sampleSize} iterations reached content, no timing data. ` +
          `First error: ${summary.sampleErrorMessage}`,
      );
    }

    // proxyBytesTransferred (measured via CDP Network.loadingFinished) and captchaSolveRate (only
    // non-null for browserless's full-stealth path) feed metered cost when present. Unmeasured proxy bytes,
    // or no per-GB rate to price them at, leave cost null (unknown) rather than priced as zero bandwidth.
    // proxyGbMeasured/captchaSolvesMeasured on the row disclose which case applied.
    const entry = (pricing as unknown as { providers: Record<string, PricingEntry> }).providers[provider.name];
    const measuredProxyGb = summary.proxyBytesTransferred !== null ? summary.proxyBytesTransferred / 1e9 : 0;
    const measuredCaptchaSolves = summary.captchaSolveRate ?? 0;
    const cost =
      entry && summary.fullRoundTrip && !proxyCostUnknown(entry, stealth, summary.proxyBytesTransferred)
        ? computeCost(
            provider.name,
            entry,
            stealth,
            summary.fullRoundTrip.meanMs,
            measuredProxyGb,
            measuredCaptchaSolves,
          )
        : null;

    reportRow({
      provider: provider.name,
      stealthTier: stealth,
      region,
      providerRegion: providerRegions.get(provider.name),
      browserlessWsEndpoint: provider.name === 'browserless' ? browserlessWsEndpoint : undefined,
      targetSet: setName,
      target: target.id,
      url: target.url,
      antibot: target.antibot,
      concurrency,
      ...summary,
      cost,
      proxyGbMeasured: summary.proxyBytesTransferred !== null,
      captchaSolvesMeasured: summary.captchaSolveRate !== null,
    });
    progress.complete();
  }
}

async function main() {
  const cellsByProvider = new Map(
    selectedProviders.map((provider) => [provider.name, plan.cells.filter((cell) => cell.provider === provider)]),
  );
  const totalCells = plan.cells.length;
  reportPlannedMatrix(totalCells, new Set(plan.cells.map((cell) => cell.setName)));
  console.error(`Writing results to ${resultsWriter.path}`);

  // One row per selected provider, one unit per cell within it (provider x stealth x target x concurrency,
  // matching the validated plan above) — a cell's sampleSize iterations run inside it, surfaced as sub-progress
  // via progress.update() rather than as their own units, since --n varies per run and shouldn't change what
  // "1 cell" means to a bar.
  const multi = createMultiProgress(
    selectedProviders.map((p) => ({ key: p.name, total: cellsByProvider.get(p.name)?.length ?? 0, label: p.name })),
  );

  // allSettled, not all: a rejection here means something outside runProvider's own error handling (e.g. a
  // disk write failing) — Promise.all would abort the whole run and discard every other provider's in-flight
  // work. No try/finally around this needed (unlike the single-bar version this replaced): allSettled never
  // rejects, so multi.finish() below always runs.
  // Node exits as soon as the event loop empties, even with an awaited promise still unsettled — a vendor SDK
  // that never settles its session promise would end the run right here, and the rows already on disk would
  // look like a complete result set with a 0 exit code. beforeExit is the only hook that still fires then (it's
  // skipped by process.exit() and by an uncaught throw, both of which already fail the run loudly). Every skip
  // path that writes no row is excluded from the plan too, so this compares like with like: a cell whose
  // every iteration failed still reports its row.
  process.once('beforeExit', () => {
    if (rowsWritten < totalCells) {
      console.error(`Incomplete run: ${rowsWritten} of ${totalCells} planned cells reported a row.`);
      process.exitCode = 1;
    }
  });

  const skipLogs = new Map(selectedProviders.map((p) => [p.name, createCollapsingLog(p.name)] as const));

  const results = await Promise.allSettled(
    selectedProviders.map((provider) =>
      runProvider(
        provider,
        cellsByProvider.get(provider.name) ?? [],
        multi.forKey(provider.name),
        skipLogs.get(provider.name)!,
        plan.skips.filter((skip) => skip.provider === provider),
      ),
    ),
  );
  multi.finish();
  // After finish(), so these land as ordinary lines under the (now cleared) block rather than one repaint each.
  for (const log of skipLogs.values()) for (const line of log.summary()) console.error(line);
  // The rows aren't echoed to a terminal any more (see reportRow), so say what landed and where.
  console.error(`Wrote ${rowsWritten} rows to ${resultsWriter.path}`);
  for (const [i, result] of results.entries()) {
    if (result.status === 'rejected') {
      console.error(`${selectedProviders[i].name} failed unexpectedly:`, result.reason);
      // exitCode, not exit() — lets other providers finish flushing rows while still failing the process so CI can't mistake a partial run for a clean one.
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
