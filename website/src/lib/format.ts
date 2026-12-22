/** Display formatting. Pure functions; no imputation; null in, "--" out. */

export { formatRunnerRegion } from '../../../shared/region-label';

export function fmtMs(v: number | null | undefined): string {
  if (v == null) return '--';
  if (v >= 10_000) return `${(v / 1000).toFixed(1)}s`;
  return `${Math.round(v).toLocaleString('en-US')}`;
}

/** Human-readable millisecond duration with a unit that never produces "12.8s ms". */
export function fmtDurationMs(v: number | null | undefined): string {
  if (v == null) return '--';
  return v >= 10_000 ? fmtMs(v) : `${fmtMs(v)} ms`;
}

export function fmtPct(v: number | null | undefined, digits = 0): string {
  if (v == null) return '--';
  return `${(v * 100).toFixed(digits)}%`;
}

export function fmtUsd(v: number | null | undefined, digits = 2): string {
  if (v == null) return '--';
  return `$${v.toFixed(digits)}`;
}

/** Show a cost only when every underlying observation reported complete cost data. */
export function fmtCoveredUsd(
  v: number | null | undefined,
  coverageRate: number | null | undefined,
  digits = 4,
): string {
  return coverageRate === 1 ? fmtUsd(v, digits) : '--';
}

/**
 * Hourly list price from the harness's 10-minute-normalized session figure.
 * costAt10MinSessionUsd is a fixed-duration constant, so ×6 is a pure unit
 * conversion; same number, friendlier unit.
 */
export function fmtUsdPerHour(tenMinUsd: number | null | undefined, digits = 2): string {
  if (tenMinUsd == null) return '--';
  return `$${(tenMinUsd * 6).toFixed(digits)}`;
}

export function fmtSignedPct(v: number | null | undefined, digits = 0): string {
  if (v == null) return '--';
  const s = v.toFixed(digits);
  return v > 0 ? `+${s}%` : `${s}%`;
}

export function fmtSignedPts(v: number | null | undefined, digits = 1): string {
  if (v == null) return '--';
  const s = v.toFixed(digits);
  return v > 0 ? `+${s} pts` : `${s} pts`;
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** Timestamp the site treats as a run's published date: recovery review time when present, otherwise the run header. */
export function publishedRunTimestamp(meta: {
  timestamp: string;
  targetedRecoveryReview?: { latestMeasurementAt?: string };
}): string {
  return meta.targetedRecoveryReview?.latestMeasurementAt ?? meta.timestamp;
}

/** Human name for a provider slug. Same treatment for all nine; no wordmark favoritism. */
const PROVIDER_NAMES: Record<string, string> = {
  anchorbrowser: 'Anchor Browser',
  browserbase: 'Browserbase',
  browserless: 'Browserless',
  browserusecloud: 'Browser Use',
  driver: 'Driver',
  hyperbrowser: 'Hyperbrowser',
  kernel: 'Kernel',
  notte: 'Notte',
  steel: 'Steel',
};

export function providerName(slug: string): string {
  return PROVIDER_NAMES[slug] ?? slug;
}

/** Accessible name for a provider logo that identifies the vendor. */
export function providerLogoAlt(slug: string): string {
  return `${providerName(slug)} logo`;
}

const ANTIBOT_NAMES: Record<string, string> = {
  akamai: 'Akamai',
  'aws-waf': 'AWS WAF',
  cloudflare: 'Cloudflare',
  datadome: 'DataDome',
  kasada: 'Kasada',
  perimeterx: 'PerimeterX (HUMAN)',
  ticketmaster: 'Ticketmaster',
};

export function antibotName(slug: string): string {
  return ANTIBOT_NAMES[slug] ?? slug;
}
