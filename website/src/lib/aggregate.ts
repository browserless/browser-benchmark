import { COST_MIN_SESSION_S, MIN_SAMPLES, MIN_TARGETS } from '@/config';
import {
  classifyRow,
  providerScopeStatus,
  rowErrorMessages,
  scopeHarnessError,
  type ProviderScopeStatus,
  type RowStatus,
} from './classify';
import type { PricingInfo } from './loader';
import type { ResultRow, RunFile, Track1Metadata as RunMetadata, Stats } from '../../../shared/results-schema';
import {
  computeCost,
  entryAsOf,
  proxyCostUnknown,
  resolveHourlyRate,
  type PricingEntry,
} from '../../../shared/session-pricing';

/**
 * Pure aggregation over parsed runs. No rendering concerns, no filesystem
 * access. Everything the client displays is computed here at build time.
 *
 * Integrity rules implemented here:
 *  - 3.1 never impute: a missing value stays null, never 0.
 *  - 3.2 sample sizes accompany every figure; provisional below MIN_SAMPLES.
 *  - 3.3 harness_error rows are excluded from all scoring; a provider whose
 *    scope is majority harness_error is "not benchmarked", not 0%.
 *  - 3.6 target counts accompany every figure; thin below MIN_TARGETS.
 *  - 3.7 costAt10MinSessionUsd is a per-provider constant and is never
 *    averaged; costPer1000SessionsUsd is summarized as a median across targets.
 */

export type TargetSet = 'baseline' | 'protected';
export type Concurrency = 1 | 5;

export interface MetricValue {
  value: number | null;
  /** Total iterations backing the figure (sum of sampleSize over included rows). */
  n: number;
  /** Distinct targets backing the figure. */
  targetCount: number;
}

export interface LatencyValue extends MetricValue {
  /** value ± median per-target stdDev, when aggregate stats exist. */
  bandLoMs: number | null;
  bandHiMs: number | null;
}

export interface Cell {
  provider: string;
  targetSet: TargetSet;
  concurrency: Concurrency;
  /** null = all antibot vendors (or baseline, which has none). */
  antibot: string | null;
  status: ProviderScopeStatus;
  /** Raw error text when status is not_benchmarked. */
  harnessError: string | null;
  rowCount: number;
  /** Largest per-target sampleSize among scoring rows. 1 = single-shot. */
  maxSampleSize: number;
  /** True when no row in the cell has a real distribution (rule 3.2). */
  sampleProvisional: boolean;
  /** True when the cell is backed by fewer than MIN_TARGETS targets (rule 3.6). */
  thinTargets: boolean;

  bypassRate: MetricValue;
  failureRate: MetricValue;
  completionRate: MetricValue;

  sessionReadyMs: LatencyValue;
  navigationMs: LatencyValue;
  fullRoundTripMs: LatencyValue;
  consistencyMs: MetricValue;

  /** Per-provider constant list price at a fixed 10-minute session. Never averaged. */
  costAt10MinUsd: number | null;
  /** Median across targets of the duration-derived per-1000-sessions cost. */
  costPer1000Usd: MetricValue;
  /** Median measured per-session cost (feeds the projector). */
  costPerSessionUsd: number | null;
  /** True when any priced row used peer-estimated proxy bytes (see repriceRun); the cost is an estimate. */
  costEstimated: boolean;
  /**
   * Median per-session cost under each published plan's rates, keyed by plan name (feeds the projector).
   * addOnUsd is the proxy/CAPTCHA/egress part of it, so plan allowances for browser time and for proxy
   * bandwidth can each apply to their own usage.
   */
  costPerSessionByPlanUsd: Record<string, PlanSessionCost>;

  /** Most common browser version among scoring rows, if reported. */
  browserVersion: string | null;
}

export interface SlimIteration {
  sessionReadyMs: number | null;
  navigationMs: number | null;
  fullRoundTripMs: number | null;
  failed: boolean;
  blocked: boolean;
  errorMessage: string | null;
}

/** Per-target row shipped to the client for table expansion and the failure explorer. */
export interface SlimRow {
  provider: string;
  /** Stealth mode actually used for this row; protected controls may still use `none`. */
  stealthTier: ResultRow['stealthTier'];
  /** Physical origin of the runner that produced this row. */
  runnerRegion: string;
  /** Provider-side browser compute region; null means the provider selected its default. */
  providerRegion: string | null;
  /** Safe Browserless fleet identity; null for other providers and historical rows. */
  browserlessWsEndpoint: string | null;
  targetSet: TargetSet;
  target: string;
  url: string;
  antibot: string | null;
  concurrency: Concurrency;
  sampleSize: number;
  status: RowStatus;
  errorMessages: string[];
  allFailed: boolean;
  failureRate: number;
  blockedRate: number;
  bypassRate: number;
  sessionReady: Stats | null;
  navigation: Stats | null;
  fullRoundTrip: Stats | null;
  cost: { perSessionUsd: number; per1000Usd: number; at10MinUsd: number; estimated: boolean } | null;
  browserVersion: string | null;
  isIsolatedColdStart: boolean;
  iterations: SlimIteration[];
}

export interface ProviderRowStats {
  blocked: number;
  infraFailure: number;
  harnessError: number;
  total: number;
  /** Every row for this provider is a single sample. */
  singleShot: boolean;
}

export interface HistoryEntry {
  fileName: string;
  track: string;
  timestamp: string;
  gitSha: string | null;
  gitDirty: boolean | null;
  reviewedSnapshotOnly?: boolean;
  region: string;
  nodeVersion: string;
  providerCount: number;
  rowCount: number;
  targetSetSchemaVersions: Record<string, number>;
  pricingSchemaVersion: number;
  pricingLastUpdated: string;
}

export interface Summary {
  meta: RunMetadata;
  fileName: string;
  /** Set when this region's protected-target rows come from another origin's run in the same version. */
  protectedMeasuredFrom?: string;
  providers: string[];
  antibots: { name: string; targetCount: number }[];
  targetCounts: { baseline: number; protected: number };
  /** Providers with any pricing data in this run. */
  providersWithPricing: string[];
  /** True when any row measured proxy GB / CAPTCHA solves (cost completeness, rule 3.4). */
  proxyGbMeasured: boolean;
  captchaSolvesMeasured: boolean;
  cells: Cell[];
  /** True only when this snapshot contains real protected-path stealth measurements. */
  hasFullStealth: boolean;
  /** Per-provider row counts, so views that only need totals don't need `rows`. */
  providerRowStats: Record<string, ProviderRowStats>;
  /**
   * Per-target detail rows. The homepage inlines its summary without them
   * (see SummaryWithoutRows) and fetches them from /api/rows/ only when needed.
   */
  rows: SlimRow[];
  history: HistoryEntry[];
  /** Published plan tables from the harness's pricing.json snapshot, if present. */
  pricing: PricingInfo | null;
}

// ---------------------------------------------------------------------------
// small numeric helpers

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mode(values: string[]): string | null {
  if (values.length === 0) return null;
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

// ---------------------------------------------------------------------------
// per-row latency extraction

type LatencyField = 'sessionReady' | 'navigation' | 'fullRoundTrip';
const ITERATION_FIELD: Record<LatencyField, keyof SlimIteration> = {
  sessionReady: 'sessionReadyMs',
  navigation: 'navigationMs',
  fullRoundTrip: 'fullRoundTripMs',
};

/**
 * A row's latency observation. Aggregate median when a distribution exists;
 * otherwise the single successful iteration's raw timing (rule 3.1: the
 * fallback is the recorded observation, never an imputed value). Rows where
 * every iteration failed contribute nothing; their timings are meaningless.
 */
/** Historical rows omit scenario; only explicit multi-page rows are excluded from current rankings. */
export function isSinglePageRow(row: ResultRow): boolean {
  return row.scenario !== 'multi-page';
}

export function singlePageRows(rows: ResultRow[]): ResultRow[] {
  return rows.filter(isSinglePageRow);
}

export function rowLatencyMs(row: ResultRow, field: LatencyField): number | null {
  if (row.allFailed) return null;
  const stats = row[field];
  if (stats) return stats.medianMs;
  const key = ITERATION_FIELD[field] as 'sessionReadyMs' | 'navigationMs' | 'fullRoundTripMs';
  for (const it of row.firstBatch.iterations) {
    if (!it.failed && !it.blocked && it[key] != null) return it[key] as number;
  }
  return null;
}

// ---------------------------------------------------------------------------
// cell computation

function metricOver(rows: ResultRow[], value: (r: ResultRow) => number | null): MetricValue {
  const contributing = rows.filter((r) => value(r) != null);
  return {
    value: mean(contributing.map((r) => value(r) as number)),
    n: contributing.reduce((a, r) => a + r.sampleSize, 0),
    targetCount: new Set(contributing.map((r) => r.target)).size,
  };
}

function latencyOver(rows: ResultRow[], field: LatencyField): LatencyValue {
  const observations = rows
    .map((r) => ({ row: r, v: rowLatencyMs(r, field) }))
    .filter((o): o is { row: ResultRow; v: number } => o.v != null);
  const value = median(observations.map((o) => o.v));
  const stdDevs = observations.map((o) => o.row[field]?.stdDevMs).filter((s): s is number => s != null);
  const spread = median(stdDevs);
  return {
    value,
    n: observations.reduce((a, o) => a + o.row.sampleSize, 0),
    targetCount: new Set(observations.map((o) => o.row.target)).size,
    bandLoMs: value != null && spread != null ? Math.max(0, value - spread) : null,
    bandHiMs: value != null && spread != null ? value + spread : null,
  };
}

export function computeCell(
  provider: string,
  targetSet: TargetSet,
  concurrency: Concurrency,
  antibot: string | null,
  allRows: ResultRow[],
): Cell {
  const rows = allRows.filter(
    (r) =>
      r.provider === provider &&
      r.targetSet === targetSet &&
      r.concurrency === concurrency &&
      (antibot === null || r.antibot === antibot),
  );

  const status = providerScopeStatus(rows);
  const scoring = rows.filter((r) => classifyRow(r) !== 'harness_error');
  const targetCount = new Set(scoring.map((r) => r.target)).size;
  const maxSampleSize = scoring.reduce((a, r) => Math.max(a, r.sampleSize), 0);

  const emptyMetric: MetricValue = { value: null, n: 0, targetCount: 0 };
  const emptyLatency: LatencyValue = { ...emptyMetric, bandLoMs: null, bandHiMs: null };

  const base: Cell = {
    provider,
    targetSet,
    concurrency,
    antibot,
    status,
    harnessError: status === 'not_benchmarked' ? scopeHarnessError(rows) : null,
    rowCount: rows.length,
    maxSampleSize,
    sampleProvisional: maxSampleSize < MIN_SAMPLES,
    thinTargets: targetCount < MIN_TARGETS,
    bypassRate: emptyMetric,
    failureRate: emptyMetric,
    completionRate: emptyMetric,
    sessionReadyMs: emptyLatency,
    navigationMs: emptyLatency,
    fullRoundTripMs: emptyLatency,
    consistencyMs: emptyMetric,
    costAt10MinUsd: null,
    costPer1000Usd: emptyMetric,
    costPerSessionUsd: null,
    costEstimated: false,
    costPerSessionByPlanUsd: {},
    browserVersion: null,
  };

  // Not-benchmarked scopes publish no numbers at all (rule 3.3).
  if (status !== 'benchmarked') return base;

  const completed = scoring.filter((r) => !r.allFailed);
  const withCost = completed.filter((r) => r.cost != null);

  return {
    ...base,
    bypassRate: metricOver(scoring, (r) => r.bypassRate),
    failureRate: metricOver(scoring, (r) => r.failureRate),
    completionRate: metricOver(scoring, (r) => (r.allFailed ? 0 : 1)),
    sessionReadyMs: latencyOver(scoring, 'sessionReady'),
    navigationMs: latencyOver(scoring, 'navigation'),
    fullRoundTripMs: latencyOver(scoring, 'fullRoundTrip'),
    consistencyMs: (() => {
      const withStats = completed.filter((r) => r.fullRoundTrip != null);
      return {
        value: median(withStats.map((r) => r.fullRoundTrip!.stdDevMs)),
        n: withStats.reduce((a, r) => a + r.sampleSize, 0),
        targetCount: new Set(withStats.map((r) => r.target)).size,
      };
    })(),
    // A per-provider constant published rate; read, never averaged (rule 3.7). A $0 rate means the provider
    // doesn't bill browser time at all (Driver bills bandwidth only), so it has no comparable hourly price:
    // null keeps it out of price rankings instead of listing it as the cheapest browser hour.
    costAt10MinUsd: scoring.find((r) => r.cost != null)?.cost?.costAt10MinSessionUsd || null,
    costPer1000Usd: {
      value: median(withCost.map((r) => r.cost!.costPer1000SessionsUsd)),
      n: withCost.reduce((a, r) => a + r.sampleSize, 0),
      targetCount: new Set(withCost.map((r) => r.target)).size,
    },
    costPerSessionUsd: median(withCost.map((r) => r.cost!.costPerSessionUsd)),
    costEstimated: withCost.some(isCostEstimated),
    costPerSessionByPlanUsd: medianByPlan(withCost),
    browserVersion: mode(scoring.map((r) => r.browserVersion).filter((b): b is string => b != null)),
  };
}

// ---------------------------------------------------------------------------
// summary

/** Retains the provenance and metrics needed by client-side result drill-downs. */
export function toSlimRow(row: ResultRow): SlimRow {
  return {
    provider: row.provider,
    stealthTier: row.stealthTier,
    runnerRegion: row.region,
    providerRegion: row.providerRegion ?? null,
    browserlessWsEndpoint: row.browserlessWsEndpoint ?? null,
    targetSet: row.targetSet,
    target: row.target,
    url: row.url,
    antibot: row.antibot ?? null,
    concurrency: row.concurrency as Concurrency,
    sampleSize: row.sampleSize,
    status: classifyRow(row),
    errorMessages: rowErrorMessages(row),
    allFailed: row.allFailed,
    failureRate: row.failureRate,
    blockedRate: row.blockedRate,
    bypassRate: row.bypassRate,
    sessionReady: row.sessionReady,
    navigation: row.navigation,
    fullRoundTrip: row.fullRoundTrip,
    cost: row.cost
      ? {
          perSessionUsd: row.cost.costPerSessionUsd,
          per1000Usd: row.cost.costPer1000SessionsUsd,
          at10MinUsd: row.cost.costAt10MinSessionUsd,
          estimated: isCostEstimated(row),
        }
      : null,
    browserVersion: row.browserVersion ?? null,
    isIsolatedColdStart: row.firstBatch.isIsolatedColdStart,
    iterations: row.firstBatch.iterations.map((it) => ({
      sessionReadyMs: it.sessionReadyMs ?? null,
      navigationMs: it.navigationMs ?? null,
      fullRoundTripMs: it.fullRoundTripMs ?? null,
      failed: it.failed,
      blocked: it.blocked,
      errorMessage: it.errorMessage ?? null,
    })),
  };
}

/** True only when this snapshot contains real protected-path stealth measurements. */
export function hasFullStealthCoverage(summary: Pick<Summary, 'hasFullStealth'>): boolean {
  return summary.hasFullStealth;
}

function providerRowStats(providers: string[], rows: SlimRow[]): Record<string, ProviderRowStats> {
  return Object.fromEntries(
    providers.map((provider) => {
      const mine = rows.filter((row) => row.provider === provider);
      return [
        provider,
        {
          blocked: mine.filter((row) => row.status === 'blocked').length,
          infraFailure: mine.filter((row) => row.status === 'infra_failure').length,
          harnessError: mine.filter((row) => row.status === 'harness_error').length,
          total: mine.length,
          singleShot: mine.every((row) => row.sampleSize === 1),
        },
      ];
    }),
  );
}

export function historyEntry(run: RunFile): HistoryEntry {
  return {
    fileName: run.fileName,
    track: run.meta.track,
    timestamp: run.meta.timestamp,
    gitSha: run.meta.gitSha,
    gitDirty: run.meta.gitDirty,
    reviewedSnapshotOnly: Boolean(run.meta.provenanceReview),
    region: run.meta.region,
    nodeVersion: run.meta.nodeVersion,
    providerCount: new Set(run.rows.map((r) => r.provider)).size,
    rowCount: run.rows.length,
    targetSetSchemaVersions: run.meta.targetSetSchemaVersions,
    pricingSchemaVersion: run.meta.pricingSchemaVersion,
    pricingLastUpdated: run.meta.pricingLastUpdated,
  };
}

/** Borrow protected measurements from one run in the same monthly version, retaining row origins. */
export function buildRegionalSummary(run: RunFile, monthRuns: RunFile[], pricing: PricingInfo | null = null): Summary {
  const localRows = singlePageRows(run.rows);
  const donor = localRows.some((row) => row.targetSet === 'protected' && row.stealthTier === 'full')
    ? undefined
    : monthRuns.find(
        (entry) =>
          (run.meta.targetSnapshot || entry.meta.targetSnapshot
            ? run.meta.targetSnapshot?.snapshotHash === entry.meta.targetSnapshot?.snapshotHash
            : true) &&
          singlePageRows(entry.rows).some((row) => row.targetSet === 'protected' && row.stealthTier === 'full'),
      );
  const input = {
    ...run,
    meta:
      donor && (run.meta.measurementSources || donor.meta.measurementSources)
        ? {
            ...run.meta,
            ...(donor.meta.targetedRecoveryReview
              ? {
                  targetedRecoveryReview: {
                    ...donor.meta.targetedRecoveryReview,
                    latestMeasurementAt: [run.meta.timestamp, donor.meta.targetedRecoveryReview.latestMeasurementAt]
                      .sort()
                      .at(-1)!,
                  },
                }
              : {}),
            measurementSources: [
              ...new Map(
                [...(run.meta.measurementSources ?? []), ...(donor.meta.measurementSources ?? [])].map((source) => [
                  source.filename,
                  source,
                ]),
              ).values(),
            ],
          }
        : run.meta,
    rows: [
      ...localRows.filter((row) => row.targetSet !== 'protected'),
      ...singlePageRows((donor ?? run).rows).filter(
        (row) => row.targetSet === 'protected' && row.stealthTier === 'full',
      ),
    ],
  };
  return { ...buildSummary([input], pricing), ...(donor ? { protectedMeasuredFrom: donor.meta.region } : {}) };
}

/** One session's cost under a plan, with its proxy/CAPTCHA/egress add-ons broken out. */
export interface PlanSessionCost {
  usd: number;
  addOnUsd: number;
  /** Browser-time rate the run was priced at on this plan (the browser type it actually ran as), USD/hour. */
  hourlyRateUsd?: number;
}

/** A row repriced against current pricing (see repriceRun). */
type RepricedRow = ResultRow & { costEstimated?: true; costByPlan?: Record<string, PlanSessionCost> };

function isCostEstimated(row: ResultRow): boolean {
  return (row as RepricedRow).costEstimated === true;
}

/**
 * Per-plan per-session cost over the rows priced under that plan: the median browser-time part and the median
 * add-on part, taken separately so each allowance sees its own typical usage, with the total as their sum.
 */
export function medianByPlan(rows: ResultRow[]): Record<string, PlanSessionCost> {
  const byPlan = new Map<string, PlanSessionCost[]>();
  for (const row of rows) {
    for (const [plan, cost] of Object.entries((row as RepricedRow).costByPlan ?? {})) {
      byPlan.set(plan, [...(byPlan.get(plan) ?? []), cost]);
    }
  }
  return Object.fromEntries(
    [...byPlan].map(([plan, costs]) => {
      const timeUsd = median(costs.map((c) => c.usd - c.addOnUsd))!;
      const addOnUsd = median(costs.map((c) => c.addOnUsd))!;
      return [plan, { usd: timeUsd + addOnUsd, addOnUsd, hourlyRateUsd: costs[0].hourlyRateUsd }];
    }),
  );
}

/** One session's cost under each purchasable plan's rates; plans whose rates can't price it are left out. */
function costByPlan(
  provider: string,
  entry: PricingEntry & { plans?: { name: string; monthly_usd?: number | null; legacy?: boolean }[] },
  row: ResultRow,
  proxyBytes: number | null,
): Record<string, PlanSessionCost> {
  const costs: Record<string, PlanSessionCost> = {};
  for (const plan of entry.plans ?? []) {
    if (plan.legacy || typeof plan.monthly_usd !== 'number') continue;
    const atPlan = { ...entry, assumed_plan: plan.name, assumed_plan_at_scale: plan.name };
    if (proxyCostUnknown(atPlan, row.stealthTier, proxyBytes)) continue;
    try {
      const price = (gb: number, solves: number) =>
        computeCost(provider, atPlan, row.stealthTier, row.fullRoundTrip!.meanMs, gb, solves).costPerSessionUsd;
      const usd = price((proxyBytes ?? 0) / 1e9, row.captchaSolveRate ?? 0);
      costs[plan.name] = {
        usd,
        addOnUsd: usd - price(0, 0),
        hourlyRateUsd: resolveHourlyRate(provider, atPlan, plan.name),
      };
    } catch {
      // No rate for this plan (e.g. a free tier without a published hourly rate).
    }
  }
  return costs;
}

/**
 * Proxy bytes to price a full-stealth row whose own bytes were never measured: the median of what the other
 * providers measured on the same target in the same run. Every such provider routes the same page through a
 * residential proxy, so this is the closest available measure of what the page costs to load. It likely
 * overstates a provider that blocks ads (Browserless does), which errs against the provider rather than in
 * its favour. Rows where every iteration failed or was blocked only loaded an error or challenge page, so
 * they're left out, as they are from displayed costs. Null when no other provider measured the target, and
 * the row stays unpriced.
 */
function peerProxyBytes(rows: ResultRow[]): (target: string, provider: string) => number | null {
  const byTarget = new Map<string, { provider: string; bytes: number }[]>();
  for (const row of rows) {
    if (row.stealthTier !== 'full' || row.allFailed || row.proxyBytesTransferred == null) continue;
    byTarget.set(row.target, [
      ...(byTarget.get(row.target) ?? []),
      { provider: row.provider, bytes: row.proxyBytesTransferred },
    ]);
  }
  return (target, provider) =>
    median((byTarget.get(target) ?? []).filter((peer) => peer.provider !== provider).map((peer) => peer.bytes));
}

/**
 * Reprice a run's rows against the current pricing.json entries, with the same function the runner uses, so
 * a price change reaches every displayed cost and the spend projector without re-running the benchmark.
 * Timings and measured proxy/CAPTCHA usage are untouched; only the rates applied to them change. The
 * persisted JSONL keeps its as-run cost. A full-stealth row with no measured proxy bytes is priced from its
 * peers' bytes on the same target and flagged costEstimated, so every display can say so.
 */
export function repriceRun(run: RunFile, pricing: PricingInfo): RunFile {
  const entries = pricing.entries ?? {};
  const rankingRows = singlePageRows(run.rows);
  const peers = peerProxyBytes(rankingRows);
  const rows = rankingRows.map((row): RepricedRow => {
    // Priced as the run was actually configured (e.g. Kernel's browser type before and after a switch).
    const entry = entries[row.provider] && entryAsOf(entries[row.provider], run.meta.timestamp);
    const measured = row.proxyBytesTransferred ?? null;
    const estimated = measured === null && row.stealthTier === 'full' ? peers(row.target, row.provider) : null;
    const proxyBytes = measured ?? estimated;
    if (!entry || !row.fullRoundTrip || proxyCostUnknown(entry, row.stealthTier, proxyBytes)) {
      return { ...row, cost: null };
    }
    const price = (durationMs: number) =>
      computeCost(row.provider, entry, row.stealthTier, durationMs, (proxyBytes ?? 0) / 1e9, row.captchaSolveRate ?? 0);
    // Per-1,000 projections price each session for at least COST_MIN_SESSION_S, like the spend projector;
    // per-session cost stays at the measured length.
    const cost = {
      ...price(row.fullRoundTrip.meanMs),
      costPer1000SessionsUsd: price(Math.max(row.fullRoundTrip.meanMs, COST_MIN_SESSION_S * 1000))
        .costPer1000SessionsUsd,
    };
    const byPlan = costByPlan(row.provider, entry, row, proxyBytes);
    return estimated === null
      ? { ...row, cost, costByPlan: byPlan }
      : { ...row, cost, costByPlan: byPlan, costEstimated: true };
  });
  return {
    ...run,
    meta: { ...run.meta, pricingSchemaVersion: pricing.schemaVersion, pricingLastUpdated: pricing.lastUpdated },
    rows,
  };
}

/**
 * Build the precomputed summary the client consumes, from the latest run of a
 * track plus history entries for every run.
 */
export function buildSummary(inputRuns: RunFile[], inputPricing: PricingInfo | null = null): Summary {
  if (inputRuns.length === 0) throw new Error('buildSummary: no runs');
  const { entries, ...pricing } = inputPricing ?? {};
  const runs = entries && inputPricing ? inputRuns.map((run) => repriceRun(run, inputPricing)) : inputRuns;
  const latest = runs[0];
  const rows = singlePageRows(latest.rows);

  const providers = [...new Set(rows.map((r) => r.provider))].sort();
  const antibotNames = [...new Set(rows.filter((r) => r.antibot != null).map((r) => r.antibot as string))].sort();
  const antibots = antibotNames.map((name) => ({
    name,
    // Target count per vendor: distinct protected targets carrying this vendor.
    targetCount: new Set(rows.filter((r) => r.antibot === name).map((r) => r.target)).size,
  }));

  const targetSets: TargetSet[] = ['baseline', 'protected'];
  const concurrencies: Concurrency[] = [1, 5];
  const cells: Cell[] = [];
  for (const provider of providers) {
    for (const targetSet of targetSets) {
      for (const concurrency of concurrencies) {
        cells.push(computeCell(provider, targetSet, concurrency, null, rows));
        if (targetSet === 'protected') {
          for (const ab of antibotNames) {
            cells.push(computeCell(provider, targetSet, concurrency, ab, rows));
          }
        }
      }
    }
  }

  const slimRows = rows.map(toSlimRow);
  return {
    meta: latest.meta,
    fileName: latest.fileName,
    providers,
    antibots,
    targetCounts: {
      baseline: new Set(rows.filter((r) => r.targetSet === 'baseline').map((r) => r.target)).size,
      protected: new Set(rows.filter((r) => r.targetSet === 'protected').map((r) => r.target)).size,
    },
    providersWithPricing: providers.filter((p) => rows.some((r) => r.provider === p && r.cost != null)),
    proxyGbMeasured: rows.some((r) => r.proxyGbMeasured),
    captchaSolvesMeasured: rows.some((r) => r.captchaSolvesMeasured),
    cells,
    hasFullStealth: rows.some((r) => r.targetSet === 'protected' && r.stealthTier === 'full'),
    providerRowStats: providerRowStats(providers, slimRows),
    rows: slimRows,
    history: runs.map(historyEntry),
    pricing: inputPricing ? (pricing as PricingInfo) : null,
  };
}

// ---------------------------------------------------------------------------
// client-side selection helpers (pure; operate on the precomputed summary)

export function findCell(
  cells: Cell[],
  provider: string,
  targetSet: TargetSet,
  concurrency: Concurrency,
  antibot: string | null,
): Cell | undefined {
  return cells.find(
    (c) =>
      c.provider === provider && c.targetSet === targetSet && c.concurrency === concurrency && c.antibot === antibot,
  );
}

export interface Degradation {
  provider: string;
  fullRoundTripPct: number | null;
  failureRateDelta: number | null;
  bypassRateDelta: number | null;
  provisional: boolean;
}

/**
 * Change from concurrency 1 (isolated) to 5 (under load), per provider.
 * Round trip is a percentage change; failure and bypass rates are absolute
 * deltas in points (a % change of a rate near zero is meaningless).
 */
export function computeDegradation(
  cells: Cell[],
  providers: string[],
  targetSet: TargetSet,
  antibot: string | null,
): Degradation[] {
  return providers.map((provider) => {
    const c1 = findCell(cells, provider, targetSet, 1, antibot);
    const c5 = findCell(cells, provider, targetSet, 5, antibot);
    const frt1 = c1?.fullRoundTripMs.value ?? null;
    const frt5 = c5?.fullRoundTripMs.value ?? null;
    return {
      provider,
      fullRoundTripPct: frt1 != null && frt5 != null && frt1 > 0 ? ((frt5 - frt1) / frt1) * 100 : null,
      failureRateDelta:
        c1?.failureRate.value != null && c5?.failureRate.value != null
          ? (c5.failureRate.value - c1.failureRate.value) * 100
          : null,
      bypassRateDelta:
        c1?.bypassRate.value != null && c5?.bypassRate.value != null
          ? (c5.bypassRate.value - c1.bypassRate.value) * 100
          : null,
      provisional: Boolean(c1?.sampleProvisional || c5?.sampleProvisional),
    };
  });
}
