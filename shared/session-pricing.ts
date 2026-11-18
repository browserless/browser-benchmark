// Prices one benchmark session from benchmark/pricing.json. Shared by the runner (cost persisted per row) and
// the website (which reprices published rows against the current pricing.json at build time).

export type StealthTier = 'none' | 'full';

/** How a provider rounds one session's bill (pricing.json `session_billing`). */
export interface SessionBilling {
  /** Browser time is billed in started increments of this many seconds. */
  increment_s?: number;
  /** Minimum billed browser time per session, in seconds. */
  minimum_s?: number;
  /** Flat fee per session created (e.g. Anchor's per-browser-creation fee). */
  per_session_usd?: number;
  /** Proxy bandwidth is billed in started increments of this many MB, with this minimum per proxied session. */
  proxy_increment_mb?: number;
  proxy_minimum_mb?: number;
}

export interface PricingEntry {
  rate_usd_per_hour: number | Record<string, number | string | undefined>;
  assumed_plan: string;
  assumed_plan_at_scale?: string;
  /** For a rate table keyed by browser type rather than plan (Kernel), the type the adapter's sessions run as. */
  browser_type?: string;
  /** Earlier browser types, each applying to runs that started before its `before` timestamp. */
  browser_type_history?: { before: string; browser_type: string }[];
  session_billing?: SessionBilling;
  stealth: {
    proxy?: {
      usd_per_gb?: number | Record<string, number | string>;
      /** Egress billed on proxyless (`none`) sessions. */
      egress_usd_per_gb_without_proxy?: number;
    };
    captcha_solving?: { usd_per_1k_solves?: number | Record<string, number> };
  };
}

export interface Cost {
  costPerSessionUsd: number;
  costPer1000SessionsUsd: number;
  costAt10MinSessionUsd: number;
}

/** The entry as it applied to a run started at `timestamp`: the browser type its sessions actually ran as. */
export function entryAsOf<T extends PricingEntry>(entry: T, timestamp: string): T {
  const at = Date.parse(timestamp);
  const earlier = (entry.browser_type_history ?? [])
    .filter((h) => at < Date.parse(h.before))
    .sort((a, b) => Date.parse(a.before) - Date.parse(b.before))[0];
  return earlier ? { ...entry, browser_type: earlier.browser_type } : entry;
}

// rate_usd_per_hour is keyed by plan, except where browser_type names the key (Kernel bills by browser type).
export function resolveHourlyRate(providerName: string, entry: PricingEntry, plan: string): number {
  const { rate_usd_per_hour } = entry;
  if (typeof rate_usd_per_hour === 'number') return rate_usd_per_hour;
  const key = entry.browser_type ?? plan;
  const rate = rate_usd_per_hour[key];
  if (typeof rate !== 'number') throw new Error(`no numeric rate_usd_per_hour for ${providerName} at key "${key}"`);
  return rate;
}

/** Seconds a provider actually bills for a session of `durationS`, after its increment and minimum. */
export function billableSeconds(entry: PricingEntry, durationS: number): number {
  const increment = entry.session_billing?.increment_s ?? 0;
  const rounded = increment > 0 ? Math.ceil(durationS / increment) * increment : durationS;
  return Math.max(rounded, entry.session_billing?.minimum_s ?? 0);
}

function billableProxyGb(entry: PricingEntry, gb: number): number {
  const increment = entry.session_billing?.proxy_increment_mb ?? 0;
  if (increment <= 0) return gb;
  const mb = Math.ceil((gb * 1000) / increment) * increment;
  return Math.max(mb, entry.session_billing?.proxy_minimum_mb ?? 0) / 1000;
}

function resolvePerGb(entry: PricingEntry, plan: string): number {
  const perGb = entry.stealth.proxy?.usd_per_gb;
  if (perGb === undefined) return 0;
  return typeof perGb === 'number' ? perGb : Number(perGb[plan] ?? 0);
}

function resolvePer1kSolves(entry: PricingEntry, plan: string): number {
  const per1k = entry.stealth.captcha_solving?.usd_per_1k_solves;
  if (per1k === undefined) return 0;
  return typeof per1k === 'number' ? per1k : Number(per1k[plan] ?? 0);
}

function hasPerGbRate(entry: PricingEntry, plan: string): boolean {
  const perGb = entry.stealth.proxy?.usd_per_gb;
  if (perGb === undefined) return false;
  return typeof perGb === 'number' || typeof perGb[plan] === 'number';
}

// Metered bandwidth needs both the bytes and a per-GB rate to price them at. Missing either, the row's
// cost is unknown: pricing session time alone would publish a floor as if it were the whole figure.
export function proxyCostUnknown(
  entry: PricingEntry,
  stealth: StealthTier,
  measuredProxyBytes: number | null,
): boolean {
  if (stealth !== 'full')
    return entry.stealth.proxy?.egress_usd_per_gb_without_proxy != null && measuredProxyBytes === null;
  // The per-1,000 projection is priced at the at-scale plan, so that plan needs a readable rate too.
  const plans = [entry.assumed_plan, entry.assumed_plan_at_scale ?? entry.assumed_plan];
  return measuredProxyBytes === null || !plans.every((plan) => hasPerGbRate(entry, plan));
}

export function computeCost(
  providerName: string,
  entry: PricingEntry,
  stealth: StealthTier,
  durationMs: number,
  measuredProxyGb: number,
  captchaSolvesUsed: number,
): Cost {
  const billableHours = billableSeconds(entry, durationMs / 1000) / 3600;
  const perSessionUsd = entry.session_billing?.per_session_usd ?? 0;
  const egressPerGb = entry.stealth.proxy?.egress_usd_per_gb_without_proxy ?? 0;

  const addOnsAt = (plan: string): number =>
    stealth === 'full'
      ? (measuredProxyGb > 0 ? billableProxyGb(entry, measuredProxyGb) * resolvePerGb(entry, plan) : 0) +
        (captchaSolvesUsed / 1000) * resolvePer1kSolves(entry, plan)
      : measuredProxyGb * egressPerGb;

  const assumedPlan = entry.assumed_plan;
  const hourlyRate = resolveHourlyRate(providerName, entry, assumedPlan);
  const addOns = addOnsAt(assumedPlan);

  const scalePlan = entry.assumed_plan_at_scale ?? assumedPlan;
  const scaleHourlyRate = resolveHourlyRate(providerName, entry, scalePlan);
  const costPerSessionAtScaleUsd = scaleHourlyRate * billableHours + perSessionUsd + addOnsAt(scalePlan);

  return {
    costPerSessionUsd: hourlyRate * billableHours + perSessionUsd + addOns,
    costPer1000SessionsUsd: costPerSessionAtScaleUsd * 1000,
    // The published browser rate for a fixed 10 minutes, shown ×6 as a per-hour list price: no per-session fee
    // (it doesn't scale with time) and no row-specific proxy or CAPTCHA usage.
    costAt10MinSessionUsd: hourlyRate * (10 / 60),
  };
}
