import { missingEnvKeys } from './env-check.js';
import {
  DEFAULT_TARGET_CATALOG,
  defaultTargetSetFor,
  targetSet,
  type Target,
  type TargetCatalog,
  type TargetSetName,
} from './providers/targets.js';
import {
  chunkTargetsForSessions,
  parsePagesPerSession,
  parseScenarioSelection,
  sequenceId,
  type Track1Scenario,
} from './providers/multi-page.js';
import type { Provider, StealthTier } from './providers/types.js';

const CONCURRENCY_LEVELS = [1, 5] as const;
type Concurrency = (typeof CONCURRENCY_LEVELS)[number];

export interface InfrastructureRunValues {
  provider?: string[];
  stealth?: string;
  concurrency?: string;
  n?: string;
  targets?: string;
  target?: string[];
  scenario?: string;
  'pages-per-session'?: string;
}

export interface InfrastructureCell {
  provider: Provider;
  stealth: StealthTier;
  setName: TargetSetName;
  target: Target;
  targets: Target[];
  concurrency: Concurrency;
  scenario: Track1Scenario;
}

export interface InfrastructureSkip {
  provider: Provider;
  // Existing progress-label contribution: one per capped cell or empty target tier; provider/tier diagnostics stay 0.
  cellCount: number;
  message: string;
}

export function buildInfrastructureRunPlan(
  values: InfrastructureRunValues,
  availableProviders: Provider[],
  env: NodeJS.ProcessEnv = process.env,
  targetCatalog: TargetCatalog = DEFAULT_TARGET_CATALOG,
) {
  const requestedProviders = values.provider ?? [];
  rejectUnknown(
    '--provider',
    requestedProviders,
    availableProviders.map((provider) => provider.name),
  );
  const selectedProviders = requestedProviders.length
    ? availableProviders.filter((provider) => requestedProviders.includes(provider.name))
    : availableProviders;

  let selectedStealth: StealthTier[];
  if (values.stealth === undefined) selectedStealth = ['none', 'full'];
  else if (values.stealth === 'none' || values.stealth === 'full') selectedStealth = [values.stealth];
  else throw new Error(`--stealth must be "none" or "full", got "${values.stealth}"`);

  let selectedConcurrency: readonly Concurrency[];
  if (values.concurrency === undefined) selectedConcurrency = CONCURRENCY_LEVELS;
  else if (values.concurrency === '1' || values.concurrency === '5')
    selectedConcurrency = [values.concurrency === '1' ? 1 : 5];
  else throw new Error(`--concurrency must be "1" or "5", got "${values.concurrency}"`);

  const scenarios = parseScenarioSelection(values.scenario);
  const pagesPerSession = parsePagesPerSession(values['pages-per-session']);
  const sampleSize = Number(values.n ?? '10');
  if (!Number.isSafeInteger(sampleSize) || sampleSize <= 0) {
    throw new Error(`--n must be a positive integer, got "${values.n}"`);
  }
  if (values.concurrency !== undefined && sampleSize < selectedConcurrency[0]) {
    throw new Error(
      `--n must be at least --concurrency (${selectedConcurrency[0]}) to exercise that many simultaneous sessions`,
    );
  }

  let explicitTargetSet: TargetSetName | undefined;
  if (values.targets === undefined) explicitTargetSet = undefined;
  else if (values.targets === 'baseline' || values.targets === 'protected') explicitTargetSet = values.targets;
  else throw new Error(`--targets must be "baseline" or "protected", got "${values.targets}"`);

  const applicableTargetSets = [
    ...new Set(selectedStealth.map((stealth) => explicitTargetSet ?? defaultTargetSetFor(stealth))),
  ];
  const knownTargetIds = applicableTargetSets.flatMap((name) =>
    targetSet(name, targetCatalog).map((target) => target.id),
  );
  rejectUnknown('--target', values.target ?? [], knownTargetIds);

  const cells: InfrastructureCell[] = [];
  const skips: InfrastructureSkip[] = [];
  const skip = (provider: Provider, cellCount: number, message: string) => {
    const existing = skips.find((candidate) => candidate.provider === provider && candidate.message === message);
    if (existing) existing.cellCount += cellCount;
    else skips.push({ provider, cellCount, message });
  };

  for (const provider of selectedProviders) {
    const missing = missingEnvKeys(provider.envKeys, env);
    if (missing.length) {
      skip(provider, 0, `SKIP: ${provider.name} — missing required env var(s): ${missing.join(', ')}`);
      continue;
    }
    for (const stealth of selectedStealth) {
      if (stealth === 'full' && provider.stealthTogglable === false) {
        skip(provider, 0, `SKIP: ${provider.name} @ stealth=full — not stealth-togglable, identical to none`);
        continue;
      }
      const setName = explicitTargetSet ?? defaultTargetSetFor(stealth);
      const targets = values.target?.length
        ? targetSet(setName, targetCatalog).filter((target) => values.target!.includes(target.id))
        : targetSet(setName, targetCatalog);
      if (targets.length === 0) {
        skip(provider, 1, `SKIP: ${provider.name} @ stealth=${stealth} — no targets matched in the ${setName} set`);
        continue;
      }
      const scenarioTargets: Array<{ scenario: Track1Scenario; groups: Target[][] }> = [];
      if (scenarios.includes('single-page')) {
        scenarioTargets.push({ scenario: 'single-page', groups: targets.map((target) => [target]) });
      }
      if (scenarios.includes('multi-page')) {
        if (setName !== 'baseline' || stealth !== 'none') {
          skip(
            provider,
            0,
            `SKIP: ${provider.name} @ stealth=${stealth} targets=${setName}: multi-page sessions run only on the baseline set with stealth none.`,
          );
        } else if (targets.length < 3) {
          skip(
            provider,
            0,
            `SKIP: ${provider.name} @ multi-page: need at least 3 baseline targets, got ${targets.length}.`,
          );
        } else {
          scenarioTargets.push({
            scenario: 'multi-page',
            groups: chunkTargetsForSessions(targets, pagesPerSession),
          });
        }
      }

      for (const { scenario, groups } of scenarioTargets) {
        for (const group of groups) {
          const target = group[0];
          for (const concurrency of selectedConcurrency) {
            if (concurrency > sampleSize) {
              skip(
                provider,
                1,
                `SKIP: ${provider.name} @ concurrency=${concurrency} — --n=${sampleSize} cannot exercise ${concurrency} concurrent sessions.`,
              );
              continue;
            }
            if (provider.maxConcurrent !== undefined && concurrency > provider.maxConcurrent) {
              skip(
                provider,
                1,
                `SKIP: ${provider.name} @ concurrency=${concurrency} — above this provider's plan ceiling of ` +
                  `${provider.maxConcurrent} concurrent sessions; the excess would fail and inflate failureRate.`,
              );
              continue;
            }
            cells.push({
              provider,
              stealth,
              setName,
              target: scenario === 'multi-page' ? { ...target, id: sequenceId(group) } : target,
              targets: group,
              concurrency,
              scenario,
            });
          }
        }
      }
    }
  }

  if (cells.length === 0) throw new Error('No runnable Track 1 cells selected');
  return { selectedProviders, sampleSize, explicitTargetSet, cells, skips, scenarios, pagesPerSession };
}

function rejectUnknown(option: string, requested: string[], known: string[]): void {
  const unknown = [...new Set(requested.filter((value) => !known.includes(value)))];
  if (unknown.length) throw new Error(`Unknown ${option} value(s): ${unknown.join(', ')}`);
}
