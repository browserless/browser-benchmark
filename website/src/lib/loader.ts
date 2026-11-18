import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  manifestSchema,
  parsePersistedRun,
  type ManifestEntry,
  type RunFile,
  type Track2RunFile,
} from '../../../shared/results-schema';
import { resolveHourlyRate, type PricingEntry, type SessionBilling } from '../../../shared/session-pricing';

/**
 * Build-only data access. All root npm scripts run from the repository root;
 * never import this module into client code.
 */
export const RESULTS_DIR = path.resolve('official_results');
const PRICING_FILE = path.resolve('benchmark/pricing.json');

function readManifest(dir: string): { absolute: string; entries: ManifestEntry[] } {
  const absolute = path.isAbsolute(dir) ? dir : path.join(process.cwd(), dir);
  if (!fs.existsSync(absolute)) {
    throw new Error(`Results directory not found: ${absolute}. Publish benchmark runs to ${RESULTS_DIR}.`);
  }
  const manifestPath = path.join(absolute, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error(`Published results manifest not found: ${manifestPath}`);
  return { absolute, entries: manifestSchema.parse(JSON.parse(fs.readFileSync(manifestPath, 'utf8'))) };
}

function readVerifiedResult(absolute: string, entry: ManifestEntry): string {
  const content = fs.readFileSync(path.join(absolute, entry.filename), 'utf8');
  const actual = createHash('sha256').update(content).digest('hex');
  if (actual !== entry.sha256) throw new Error(`${entry.filename}: SHA-256 does not match manifest`);
  return content;
}

/** Parse one JSONL run file. Throws with file/line context on any invalid line. */
export function parseRunFile(fileName: string, content: string): RunFile {
  const parsed = parsePersistedRun(fileName, content);
  if (parsed.metadata.track !== 'track1') throw new Error(`${fileName}: expected a Track 1 run`);
  return { meta: parsed.metadata, rows: parsed.rows as RunFile['rows'], fileName };
}

export function parseTrack2RunFile(fileName: string, content: string): Track2RunFile {
  const parsed = parsePersistedRun(fileName, content);
  if (parsed.metadata.track !== 'track2') throw new Error(`${fileName}: expected a Track 2 run`);
  return { meta: parsed.metadata, rows: parsed.rows as Track2RunFile['rows'], fileName };
}

/** Whether a Track 1 result contains baseline and full-stealth protected measurements. */
export function hasCompleteTrack1Coverage(run: RunFile): boolean {
  return (
    run.rows.some((row) => row.targetSet === 'baseline' && row.stealthTier === 'none') &&
    run.rows.some((row) => row.targetSet === 'protected' && row.stealthTier === 'full')
  );
}

/** Prefer the newest complete canonical-region run, keeping partial regional runs available as history. */
export function preferredTrack1Run(runs: RunFile[], canonicalRegion = 'us-west'): RunFile | undefined {
  return (
    runs.find((run) => run.meta.region === canonicalRegion && hasCompleteTrack1Coverage(run)) ??
    runs.find(hasCompleteTrack1Coverage) ??
    runs.find((run) => run.meta.region === canonicalRegion) ??
    runs[0]
  );
}

/** Move the preferred full run to the front without changing the relative order of regional history. */
export function prioritizeTrack1Runs(runs: RunFile[], canonicalRegion = 'us-west'): RunFile[] {
  const preferred = preferredTrack1Run(runs, canonicalRegion);
  return preferred ? [preferred, ...runs.filter((run) => run !== preferred)] : [];
}

/** Runs for a given track (e.g. "track1"), newest first. */
export function loadTrackRuns(track: string, dir: string = RESULTS_DIR): RunFile[] {
  if (track !== 'track1') return [];
  const { absolute, entries } = readManifest(dir);
  return entries
    .filter((entry) => entry.track === track)
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .map((entry) => {
      const run = parseRunFile(entry.filename, readVerifiedResult(absolute, entry));
      if (run.meta.timestamp !== entry.timestamp || run.meta.gitSha !== entry.gitSha) {
        throw new Error(`${entry.filename}: run metadata does not match manifest`);
      }
      return run;
    });
}

/** Load canonical monthly releases as published, without runtime merging or replacement. */
export function loadTrack1Releases(dir: string = RESULTS_DIR): RunFile[] {
  return loadTrackRuns('track1', dir);
}

/** Published Track 2 runs, newest first. */
export function loadTrack2Runs(dir: string = RESULTS_DIR): Track2RunFile[] {
  const { absolute, entries } = readManifest(dir);
  return entries
    .filter((entry) => entry.track === 'track2')
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .map((entry) => {
      const run = parseTrack2RunFile(entry.filename, readVerifiedResult(absolute, entry));
      if (run.meta.timestamp !== entry.timestamp || run.meta.gitSha !== entry.gitSha) {
        throw new Error(`${entry.filename}: run metadata does not match manifest`);
      }
      return run;
    });
}

/**
 * Published plan tiers per provider, from the harness's pricing.json snapshot.
 * Only the fields the site consumes are extracted; the raw file remains the
 * source of truth in the harness repository.
 */
export interface ProviderPlan {
  name: string;
  monthlyUsd: number | null;
  /** Parsed from the plan table; "250+" parses to 250; missing = null. */
  maxConcurrent: number | null;
  custom: boolean;
  /** monthlyUsd is the per-month price of annual billing (pricing.json `billing: annual`). */
  billedAnnually: boolean;
  /** Browser-time rate on this plan, USD per hour; null when the plan publishes none. */
  hourlyRateUsd: number | null;
  /**
   * Total that must have been paid to date to unlock this plan's concurrency (Browser Use's tiers), in USD.
   * It's prepaid usage credit, not a fee; 0 when the plan has no such threshold.
   */
  prepaymentUsd: number;
  /** Usage the monthly fee already pays for, in USD at this plan's own rates; 0 when none or one-time only. */
  includedUsageUsd: number;
  /** Allowances that cover only one kind of usage (Browserbase: browser hours, and proxy GB). */
  includedTimeUsd: number;
  includedAddOnUsd: number;
  /**
   * Multiplier on usage beyond the allowance (1 = billed at the normal rate; Browserless units cost more as
   * overage than inside the plan). null = no published overage: the plan is a hard cap at its allowance.
   */
  overageFactor: number | null;
}

function planHourlyRate(provider: string, entry: PricingEntry, plan: string): number | null {
  try {
    return entry.rate_usd_per_hour == null ? null : resolveHourlyRate(provider, entry, plan);
  } catch {
    return null;
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** A plan's monthly included usage and overage factor, from whichever allowance fields it publishes. */
function planAllowance(
  entry: any,
  plan: any,
): Pick<ProviderPlan, 'includedUsageUsd' | 'includedTimeUsd' | 'includedAddOnUsd' | 'overageFactor'> {
  const none = { includedUsageUsd: 0, includedTimeUsd: 0, includedAddOnUsd: 0 };
  // Browserless: units at the plan's included-unit price (hourly rate / 120 units per hour).
  if (typeof plan.included_units === 'number') {
    const rate = typeof entry.rate_usd_per_hour === 'object' ? entry.rate_usd_per_hour?.[plan.name] : null;
    // A missing or non-positive rate can't value the units (and would divide by zero below).
    const unitUsd = typeof rate === 'number' && rate > 0 ? rate / 120 : null;
    if (unitUsd == null) return { ...none, overageFactor: null };
    return {
      ...none,
      includedUsageUsd: plan.included_units * unitUsd,
      overageFactor: typeof plan.overage_usd_per_unit === 'number' ? plan.overage_usd_per_unit / unitUsd : null,
    };
  }
  // Browserbase: browser hours cover browser time and proxy GB cover proxy bandwidth, each at its own
  // overage rate, so neither can pay for the other.
  if (typeof plan.included_browser_hours === 'number') {
    const hourly = plan.overage_usd_per_hour;
    if (typeof hourly !== 'number') return { ...none, overageFactor: null };
    const perGb = typeof plan.overage_usd_per_gb === 'number' ? plan.overage_usd_per_gb : 0;
    const gb = typeof plan.included_proxy_gb === 'number' ? plan.included_proxy_gb : 0;
    return {
      ...none,
      includedTimeUsd: plan.included_browser_hours * hourly,
      includedAddOnUsd: gb * perGb,
      overageFactor: 1,
    };
  }
  const capped = 'overage_usd_per_credit' in plan && plan.overage_usd_per_credit === null;
  const overageFactor = capped ? null : 1;
  if (typeof plan.included_credits_usd_monthly === 'number') {
    return { ...none, includedUsageUsd: plan.included_credits_usd_monthly, overageFactor };
  }
  // Hyperbrowser credits (1,000 = $1) renew monthly on paid plans only; the free grant is one-time.
  if (typeof plan.included_credits === 'number' && (plan.monthly_usd ?? 0) > 0) {
    return { ...none, includedUsageUsd: plan.included_credits / 1000, overageFactor };
  }
  return { ...none, overageFactor };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Normalized stealth add-on rates at the provider's assumed plan. */
export interface StealthPricing {
  /** Residential proxy list rate, USD per GB. 0 = free; null = unknown. */
  proxyUsdPerGb: number | null;
  /** Metered CAPTCHA solve rate, USD per solve; null when not separately metered. */
  captchaUsdPerSolve: number | null;
  /** Short label when CAPTCHA isn't a per-solve number ("Included (plan)", "Paid plan", "--"). */
  captchaLabel: string;
}

export interface PricingInfo {
  lastUpdated: string;
  schemaVersion: number;
  plans: Record<string, ProviderPlan[]>;
  /** Which plan tier the benchmark account ran on (drives every cost figure). */
  assumedPlan: Record<string, string | null>;
  /** The provider's own pricing page, for citation. */
  source: Record<string, string | null>;
  /** Proxy / CAPTCHA add-on rates, normalized to $/GB and $/solve. */
  stealth: Record<string, StealthPricing>;
  /** How each provider rounds a session (increment, minimum, per-session fee), for pricing other durations. */
  sessionBilling: Record<string, SessionBilling | null>;
  /** Caveats on a provider's projected cost, by target set, shown with a * in the projector. */
  projectionNotes: Record<string, Partial<Record<'baseline' | 'protected', string>>>;
  /** Raw per-provider pricing.json entries; buildSummary reprices rows with them, then drops them. */
  entries?: Record<string, PricingEntry>;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function normalizeStealth(info: any, assumedPlan: string | null): StealthPricing {
  const px = info?.stealth?.proxy ?? {};
  const cs = info?.stealth?.captcha_solving ?? {};
  const assumed = (info?.plans ?? []).find((p: any) => p.name === assumedPlan);
  // Per-unit USD (Browserless bills proxy/CAPTCHA in Units): annual (or monthly)
  // fee / included units for the assumed plan.
  const perUnit =
    assumed && typeof assumed.included_units === 'number' && assumed.included_units > 0
      ? (assumed.annual_usd_per_mo ?? assumed.monthly_usd ?? 0) / assumed.included_units
      : null;

  const pickPlan = (obj: Record<string, unknown>): number | null => {
    const v = assumedPlan ? obj[assumedPlan] : undefined;
    if (typeof v === 'number') return v;
    const anyNum = Object.values(obj).find((x) => typeof x === 'number');
    return typeof anyNum === 'number' ? anyNum : null;
  };

  let proxyUsdPerGb: number | null = null;
  if (typeof px.usd_per_gb === 'number') proxyUsdPerGb = px.usd_per_gb;
  else if (px.usd_per_gb && typeof px.usd_per_gb === 'object') proxyUsdPerGb = pickPlan(px.usd_per_gb);
  else if (typeof px.anchor_proxy_usd_per_gb === 'number') proxyUsdPerGb = px.anchor_proxy_usd_per_gb;
  else if (typeof px.residential_units_per_mb === 'number' && perUnit != null)
    proxyUsdPerGb = px.residential_units_per_mb * 1000 * perUnit; // units/MB × 1000 MB/GB × $/unit

  let captchaUsdPerSolve: number | null = null;
  let captchaLabel = '--';
  if (typeof px.captcha_solving_units_per_solve === 'number' && perUnit != null) {
    captchaUsdPerSolve = px.captcha_solving_units_per_solve * perUnit;
  } else if (cs.usd_per_1k_solves != null) {
    const per1k = typeof cs.usd_per_1k_solves === 'object' ? pickPlan(cs.usd_per_1k_solves) : cs.usd_per_1k_solves;
    if (typeof per1k === 'number') captchaUsdPerSolve = per1k / 1000;
  } else if (cs.included || assumed?.captcha_bypass === true || assumed?.managed_stealth_mode === true) {
    captchaLabel = 'Included (plan)';
  } else if (cs.requires_paid_plan) {
    captchaLabel = 'Paid plan';
  }
  return { proxyUsdPerGb, captchaUsdPerSolve, captchaLabel };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function loadPricing(file: string = PRICING_FILE): PricingInfo | null {
  const absolute = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  if (!fs.existsSync(absolute)) return null;
  const raw = JSON.parse(fs.readFileSync(absolute, 'utf8')) as {
    schema_version: number;
    last_updated: string;
    providers: Record<
      string,
      PricingEntry & {
        source?: string;
        assumed_plan?: string;
        plans?: {
          name: string;
          monthly_usd?: number | null;
          max_concurrent?: number | string | null;
          annual_usd_per_mo?: number;
          unlock_total_paid_usd?: number;
          note?: string;
          legacy?: boolean;
        }[];
        billing?: 'annual';
        projection_notes?: Partial<Record<'baseline' | 'protected', string>>;
      }
    >;
  };
  const plans: Record<string, ProviderPlan[]> = {};
  const assumedPlan: Record<string, string | null> = {};
  const source: Record<string, string | null> = {};
  const stealth: Record<string, StealthPricing> = {};
  for (const [provider, info] of Object.entries(raw.providers)) {
    // Legacy plans (no longer sold) stay in pricing.json for the account's own rates but aren't offered here.
    plans[provider] = (info.plans ?? [])
      .filter((p) => !p.legacy)
      .map((p) => {
        // A provider priced on annual billing uses each plan's annual per-month price, where one is published.
        const annual = info.billing === 'annual' && typeof p.annual_usd_per_mo === 'number';
        const fee = annual ? p.annual_usd_per_mo! : typeof p.monthly_usd === 'number' ? p.monthly_usd : null;
        const mc =
          typeof p.max_concurrent === 'number'
            ? p.max_concurrent
            : typeof p.max_concurrent === 'string'
              ? parseInt(p.max_concurrent, 10) || null
              : null;
        return {
          name: p.name,
          monthlyUsd: fee,
          maxConcurrent: mc,
          custom: p.monthly_usd == null,
          billedAnnually: fee != null && annual,
          hourlyRateUsd: planHourlyRate(provider, info, p.name),
          prepaymentUsd: typeof p.unlock_total_paid_usd === 'number' ? p.unlock_total_paid_usd : 0,
          ...planAllowance(info, p),
        };
      });
    assumedPlan[provider] = info.assumed_plan ?? null;
    // Some source fields carry trailing prose; keep just the first URL.
    source[provider] = info.source?.match(/https?:\/\/[^\s,]+/)?.[0] ?? null;
    stealth[provider] = normalizeStealth(info, info.assumed_plan ?? null);
  }
  return {
    lastUpdated: raw.last_updated,
    schemaVersion: raw.schema_version,
    plans,
    assumedPlan,
    source,
    stealth,
    sessionBilling: Object.fromEntries(
      Object.entries(raw.providers).map(([provider, info]) => [provider, info.session_billing ?? null]),
    ),
    projectionNotes: Object.fromEntries(
      Object.entries(raw.providers).map(([provider, info]) => [provider, info.projection_notes ?? {}]),
    ),
    entries: raw.providers,
  };
}
