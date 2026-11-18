// Track 1's navigation targets, split into `baseline` (no bot defense) and `protected` (named commercial
// bot defense) sets.
import baselineFile from '../tasks/baseline-targets.json' with { type: 'json' };
import protectedFile from '../tasks/protected-targets.json' with { type: 'json' };
import type { MonthlySnapshot } from '../corpus/schema.js';
import type { StealthTier } from './types.js';

export type TargetSetName = 'baseline' | 'protected';

export interface Target {
  id: string;
  url: string;
  // Substring required to count as real content — page.goto resolving only proves something loaded, not
  // that it's past a soft bot-block.
  containsText: string;
  // Bot-defense product in front of this page; absent means "no defense expected", not "not evaluated".
  antibot?: string;
  note?: string;
}

export const BASELINE_TARGETS = baselineFile.targets as Target[];
export const PROTECTED_TARGETS = protectedFile.targets as Target[];

export const TARGET_SET_SCHEMA_VERSIONS = {
  baseline: baselineFile.schema_version,
  protected: protectedFile.schema_version,
};

export interface TargetCatalog {
  baseline: Target[];
  protected: Target[];
}

export const DEFAULT_TARGET_CATALOG: TargetCatalog = {
  baseline: BASELINE_TARGETS,
  protected: PROTECTED_TARGETS,
};

export function targetCatalogFromSnapshot(snapshot: MonthlySnapshot): TargetCatalog {
  return {
    baseline: BASELINE_TARGETS,
    protected: snapshot.targets.map((target) => ({
      id: target.id,
      url: target.url,
      containsText: target.containsText,
      antibot: target.category,
    })),
  };
}

export function targetSet(name: TargetSetName, catalog: TargetCatalog = DEFAULT_TARGET_CATALOG): Target[] {
  return catalog[name];
}

// Default pairing: `none`→baseline, `full`→protected. Either tier can still run against either set, so
// `--stealth none --targets protected` works as the control proving stealth mode (not target laxity)
// causes a bypass.
export function defaultTargetSetFor(tier: StealthTier): TargetSetName {
  return tier === 'full' ? 'protected' : 'baseline';
}
