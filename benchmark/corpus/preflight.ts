import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { validationPolicyDecisions } from './apply-validation.js';
import { renderCorpusArtifacts, type SourceManifest } from './build-corpus.js';
import {
  atomicWrite,
  materializeCorpus,
  objectHash,
  readDecisions,
  readEntries,
  readValidationEvents,
  writeDecisions,
  writeValidationEvents,
} from './io.js';
import { readRecentSnapshots, sampleMonthly, writeImmutable } from './sample-monthly.js';
import type { CorpusDecision, CorpusEntry, MaterializedTarget, MonthlySnapshot, ValidationEvent } from './schema.js';
import { activeCategories, loadTaxonomy, type Taxonomy } from './taxonomy.js';
import { mapConcurrent, validateEntry } from './validate-corpus.js';

export interface PreflightState {
  entries: CorpusEntry[];
  decisions: CorpusDecision[];
  validations: ValidationEvent[];
  taxonomy: Taxonomy;
  sources: SourceManifest;
}

export interface PreflightOptions {
  month: string;
  seed?: string;
  perCategory?: number;
  recentSnapshots?: MonthlySnapshot[];
  maxRounds?: number;
  concurrency?: number;
  validate: (target: MaterializedTarget) => Promise<ValidationEvent>;
  onRound?: (round: number, pending: number) => void;
}

export interface PreflightTarget {
  id: string;
  url: string;
  category: string;
  validationId: string;
  reason: string;
}

export interface PreflightResult {
  snapshot: MonthlySnapshot;
  decisions: CorpusDecision[];
  validations: ValidationEvent[];
  rounds: number;
  validated: number;
  quarantined: PreflightTarget[];
  inconclusive: PreflightTarget[];
}

/** A timeout, network error, or unexpected status (other than 404/410) says nothing either way about the page. */
function isInconclusive({ result }: ValidationEvent): boolean {
  return (
    result.outcome === 'error' || (result.outcome === 'unreachable' && ![404, 410].includes(result.httpStatus ?? 0))
  );
}

/** Only failures that can pass on a second request are retried; another 4xx would answer the same way. */
function isTransient({ result }: ValidationEvent): boolean {
  return result.outcome === 'error' || (result.outcome === 'unreachable' && (result.httpStatus ?? 0) >= 500);
}

/**
 * Validate each sampled target, quarantine failures under the automatic policy, and resample until every target
 * in the sample has passed a fresh check. The seed is fixed from the starting corpus version: new validation events
 * change the corpus version, and a moving seed would reshuffle the whole sample every round.
 */
export async function preflightMonthly(state: PreflightState, options: PreflightOptions): Promise<PreflightResult> {
  const decisions = [...state.decisions];
  const validations = [...state.validations];
  const categories = activeCategories(state.taxonomy).map(({ id }) => id);
  const taxonomyHash = objectHash(state.taxonomy);
  const seed =
    options.seed ??
    createHash('sha256')
      .update(
        `${options.month}:${renderCorpusArtifacts(state.entries, decisions, validations, state.taxonomy, state.sources).corpusVersion}`,
      )
      .digest('hex');
  const sample = (corpusVersion: string) =>
    sampleMonthly(materializeCorpus(state.entries, decisions, validations), {
      month: options.month,
      seed,
      perCategory: options.perCategory,
      recentSnapshots: options.recentSnapshots,
      categories,
      corpusVersion,
      taxonomyHash,
    });

  const checked = new Set<string>();
  const quarantined: PreflightTarget[] = [];
  const inconclusive: PreflightTarget[] = [];
  const maxRounds = options.maxRounds ?? 10;
  let rounds = 0;
  for (;;) {
    // Only the target IDs matter here; the real corpus version is known once the loop settles.
    const pendingIds = new Set(
      sample('0'.repeat(64))
        .targets.map(({ id }) => id)
        .filter((id) => !checked.has(id)),
    );
    if (pendingIds.size === 0) break;
    if (rounds === maxRounds) throw new Error(`preflight did not converge after ${maxRounds} rounds`);
    rounds += 1;
    options.onRound?.(rounds, pendingIds.size);
    const pending = new Map(
      materializeCorpus(state.entries, decisions, validations)
        .filter(({ id }) => pendingIds.has(id))
        .map((target) => [target.id, target]),
    );
    const first = await mapConcurrent([...pending.values()], options.concurrency ?? 8, options.validate);
    // Transient failures get one more request before being reported as inconclusive.
    const retried = await mapConcurrent(
      first.filter(isTransient).map(({ targetId }) => pending.get(targetId)!),
      options.concurrency ?? 8,
      options.validate,
    );
    const retriedIds = new Set(retried.map(({ targetId }) => targetId));
    const events = [...first.filter(({ targetId }) => !retriedIds.has(targetId)), ...retried];
    validations.push(...first, ...retried);
    for (const id of pendingIds) checked.add(id);

    const additions = validationPolicyDecisions(state.entries, decisions, validations).filter(({ targetId }) =>
      pendingIds.has(targetId),
    );
    decisions.push(...additions);
    const quarantinedIds = new Set<string>();
    for (const decision of additions) {
      if (decision.status !== 'quarantined') continue;
      const target = pending.get(decision.targetId)!;
      quarantinedIds.add(target.id);
      quarantined.push({
        id: target.id,
        url: target.url,
        category: target.vendor,
        validationId: decision.validationIds[0],
        reason: decision.reasonCode ?? 'unknown',
      });
    }
    for (const event of events) {
      if (quarantinedIds.has(event.targetId) || !isInconclusive(event)) continue;
      const { httpStatus, error } = event.result;
      const target = pending.get(event.targetId)!;
      inconclusive.push({
        id: target.id,
        url: target.url,
        category: target.vendor,
        validationId: event.id,
        reason: error ?? `http-${httpStatus}`,
      });
    }
  }

  const { corpusVersion } = renderCorpusArtifacts(state.entries, decisions, validations, state.taxonomy, state.sources);
  return {
    snapshot: sample(corpusVersion),
    decisions,
    validations,
    rounds,
    validated: checked.size,
    quarantined,
    inconclusive,
  };
}

async function main(): Promise<void> {
  const args = parseArgs({
    options: {
      month: { type: 'string' },
      seed: { type: 'string' },
      'per-category': { type: 'string', default: '5' },
      entries: { type: 'string', default: 'benchmark/corpus/data/entries.ndjson' },
      decisions: { type: 'string', default: 'benchmark/corpus/state/decisions.ndjson' },
      events: { type: 'string', default: 'benchmark/corpus/validation/events.ndjson' },
      taxonomy: { type: 'string', default: 'benchmark/corpus/taxonomy.json' },
      sources: { type: 'string', default: 'benchmark/corpus/sources.json' },
      corpus: { type: 'string', default: 'benchmark/corpus/generated/stealth-urls.ndjson' },
      csv: { type: 'string', default: 'benchmark/corpus/generated/stealth-urls.csv' },
      coverage: { type: 'string', default: 'benchmark/corpus/generated/coverage.json' },
      version: { type: 'string', default: 'benchmark/corpus/generated/version.json' },
      review: { type: 'string', default: 'benchmark/corpus/generated/review-queue.ndjson' },
      'snapshots-dir': { type: 'string', default: 'benchmark/corpus/snapshots' },
      output: { type: 'string' },
      concurrency: { type: 'string', default: '8' },
      'timeout-ms': { type: 'string', default: '15000' },
      'max-rounds': { type: 'string', default: '10' },
      'fail-on-inconclusive': { type: 'boolean', default: false },
    },
  });
  if (!args.values.month) throw new Error('--month is required (YYYY-MM)');
  const concurrency = Number(args.values.concurrency);
  const timeoutMs = Number(args.values['timeout-ms']);
  const maxRounds = Number(args.values['max-rounds']);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64)
    throw new Error('concurrency must be 1-64');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000) throw new Error('timeout-ms must be at least 1000');
  if (!Number.isInteger(maxRounds) || maxRounds < 1) throw new Error('max-rounds must be a positive integer');
  const output = args.values.output ?? `${args.values['snapshots-dir']}/${args.values.month}.json`;
  // Snapshots are immutable, so refuse before spending any network requests on a month that is already sampled.
  if (existsSync(output)) throw new Error(`snapshot already exists: ${output}`);

  const [entries, decisions, validations, taxonomy, sources, recentSnapshots] = await Promise.all([
    readEntries(args.values.entries!),
    readDecisions(args.values.decisions!),
    readValidationEvents(args.values.events!),
    loadTaxonomy(args.values.taxonomy!),
    readFile(args.values.sources!, 'utf8').then((value) => JSON.parse(value) as SourceManifest),
    readRecentSnapshots(args.values['snapshots-dir']!),
  ]);
  const result = await preflightMonthly(
    { entries, decisions, validations, taxonomy, sources },
    {
      month: args.values.month,
      seed: args.values.seed,
      perCategory: Number(args.values['per-category']),
      recentSnapshots,
      maxRounds,
      concurrency,
      validate: (target) => validateEntry(target, taxonomy, timeoutMs),
      onRound: (round, pending) => console.error(`round ${round}: validating ${pending} sampled targets`),
    },
  );

  // Without a reviewer in the loop, an unverified target must not reach the benchmark. Nothing is written.
  if (args.values['fail-on-inconclusive'] && result.inconclusive.length > 0) {
    throw new Error(
      `inconclusive sampled targets: ${result.inconclusive.map(({ url, reason }) => `${url} (${reason})`).join(', ')}`,
    );
  }

  const rendered = renderCorpusArtifacts(entries, result.decisions, result.validations, taxonomy, sources);
  await Promise.all([
    writeValidationEvents(args.values.events!, result.validations),
    writeDecisions(args.values.decisions!, result.decisions),
    atomicWrite(args.values.corpus!, rendered.materialized),
    atomicWrite(args.values.csv!, rendered.csv),
    atomicWrite(args.values.coverage!, rendered.coverage),
    atomicWrite(args.values.version!, rendered.version),
    atomicWrite(args.values.review!, rendered.review),
  ]);
  await writeImmutable(output, result.snapshot);
  console.log(
    JSON.stringify(
      {
        snapshot: output,
        snapshotHash: result.snapshot.snapshotHash,
        corpusVersion: result.snapshot.corpusVersion,
        seed: result.snapshot.seed,
        rounds: result.rounds,
        validated: result.validated,
        quarantined: result.quarantined,
        inconclusive: result.inconclusive,
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] && basename(fileURLToPath(import.meta.url)) === basename(process.argv[1])) await main();
