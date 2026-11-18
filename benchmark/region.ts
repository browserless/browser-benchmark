// Resolves where a run measured from — Track 1 latencies are client-to-provider round trips, so origin matters for comparability (see shared/results-schema.ts's Track1Row.region).

import { normalizeRunnerRegion } from '../shared/region-label.js';

export const UNKNOWN_REGION = 'unknown';

// Declared, never inferred via geo-IP — that would add a network call on the measurement path and could silently mislabel a run.
export function resolveRegion(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.BENCHMARK_REGION?.trim();
  const normalized = raw ? normalizeRunnerRegion(raw) : '';
  return normalized || UNKNOWN_REGION;
}

// True when rows span more than one origin (`unknown` counts as its own) — such rows can't be compared/averaged together.
export function spansMultipleRegions(regions: string[]): boolean {
  return new Set(regions).size > 1;
}
