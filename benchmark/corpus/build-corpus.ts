import { mkdir, open, readFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  assertCorpusInvariants,
  atomicWrite,
  canonicalJson,
  corpusCsv,
  corpusHash,
  objectHash,
  readDecisions,
  readEntries,
  readValidationEvents,
  serializeDecisions,
  serializeEntries,
  serializeMaterialized,
  serializeValidationEvents,
  sortDecisions,
  sortValidationEvents,
} from './io.js';
import type { CorpusDecision, CorpusEntry, ValidationEvent } from './schema.js';
import { activeCategories, loadTaxonomy, type Taxonomy } from './taxonomy.js';

export interface SourceManifest {
  sources: { id: string }[];
  [key: string]: unknown;
}

export interface RenderedCorpusArtifacts {
  corpusVersion: string;
  coverageObject: Record<string, unknown>;
  entries: string;
  decisions: string;
  validations: string;
  taxonomy: string;
  sources: string;
  materialized: string;
  csv: string;
  coverage: string;
  version: string;
  review: string;
}

async function writeImmutable(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  try {
    const handle = await open(path, 'wx');
    try {
      await handle.writeFile(content);
    } finally {
      await handle.close();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if ((await readFile(path, 'utf8')) !== content)
      throw new Error(`immutable artifact differs: ${path}`, { cause: error });
  }
}

export function renderCorpusArtifacts(
  entries: CorpusEntry[],
  decisions: CorpusDecision[],
  validations: ValidationEvent[],
  taxonomy: Taxonomy,
  sources: SourceManifest,
): RenderedCorpusArtifacts {
  const materialized = assertCorpusInvariants(entries, decisions, validations, taxonomy, {
    enforceCategoryMinimums: false,
  });
  const taxonomyHash = objectHash(taxonomy);
  const entriesHash = corpusHash(entries);
  const sourcesHash = objectHash(sources);
  // Hash in stored order: the preflight holds these in the order its concurrent checks finished.
  const decisionsHash = objectHash(sortDecisions(decisions));
  const validationsHash = objectHash(sortValidationEvents(validations));
  const corpusVersion = objectHash({ entriesHash, decisionsHash, sourcesHash, taxonomyHash, validationsHash });
  const timestamps = [
    ...entries.flatMap((entry) => entry.provenance.map(({ firstSeenAt }) => firstSeenAt)),
    ...decisions.map(({ decidedAt }) => decidedAt),
    ...validations.map(({ result }) => result.checkedAt),
  ].sort();
  const generatedAt = timestamps.at(-1) ?? '1970-01-01T00:00:00.000Z';
  const coverageObject = {
    schemaVersion: 1,
    corpusVersion,
    generatedAt,
    totals: {
      entries: entries.length,
      eligible: materialized.filter(({ status }) => status === 'eligible').length,
      candidate: materialized.filter(({ status }) => status === 'candidate').length,
      quarantined: materialized.filter(({ status }) => status === 'quarantined').length,
      registrableDomains: new Set(materialized.map(({ domain }) => domain)).size,
    },
    categories: Object.fromEntries(
      activeCategories(taxonomy).map((category) => {
        const rows = materialized.filter(({ vendor }) => vendor === category.id);
        return [
          category.id,
          {
            total: rows.length,
            eligible: rows.filter(({ status }) => status === 'eligible').length,
            candidate: rows.filter(({ status }) => status === 'candidate').length,
            quarantined: rows.filter(({ status }) => status === 'quarantined').length,
            registrableDomains: new Set(rows.map(({ domain }) => domain)).size,
            minimumEligible: category.minimumEligible,
            targetEligible: category.targetEligible,
          },
        ];
      }),
    ),
  };
  const versionObject = {
    schemaVersion: 1,
    corpusVersion,
    generatedAt,
    entriesHash,
    sourcesHash,
    decisionsHash,
    validationsHash,
    taxonomyHash,
  };
  const reviewQueue = materialized
    .filter(({ status }) => status === 'candidate')
    .map((target) => {
      const validation = validations
        .filter(({ targetId }) => targetId === target.id)
        .sort((a, b) => b.result.checkedAt.localeCompare(a.result.checkedAt) || b.id.localeCompare(a.id))[0];
      const reasons: string[] = [];
      if (!validation) reasons.push('missing-validation');
      else {
        if (!validation.result.observedCategories.includes(target.vendor)) reasons.push('category-not-observed');
        if (!validation.result.assertionCandidate) reasons.push('missing-assertion-candidate');
        if (validation.result.authenticationDetected) reasons.push('authentication-detected');
        if (validation.result.paywallDetected) reasons.push('paywall-detected');
        if (!['reachable', 'redirected'].includes(validation.result.outcome))
          reasons.push(`outcome-${validation.result.outcome}`);
      }
      return {
        targetId: target.id,
        url: target.url,
        category: target.vendor,
        validationId: validation?.id ?? null,
        assertionCandidate: validation?.result.assertionCandidate ?? null,
        observedCategories: validation?.result.observedCategories ?? [],
        reviewState: reasons.length === 0 ? 'ready-for-human-review' : 'needs-research',
        reasons,
      };
    })
    .sort(
      (a, b) =>
        a.reviewState.localeCompare(b.reviewState) ||
        a.category.localeCompare(b.category) ||
        a.targetId.localeCompare(b.targetId),
    );
  return {
    corpusVersion,
    coverageObject,
    entries: serializeEntries(entries),
    decisions: serializeDecisions(decisions),
    validations: serializeValidationEvents(validations),
    taxonomy: `${canonicalJson(taxonomy)}\n`,
    sources: `${canonicalJson(sources)}\n`,
    materialized: serializeMaterialized(materialized),
    csv: corpusCsv(materialized),
    coverage: `${JSON.stringify(coverageObject, null, 2)}\n`,
    version: `${JSON.stringify(versionObject, null, 2)}\n`,
    review: `${reviewQueue.map((row) => canonicalJson(row)).join('\n')}\n`,
  };
}

async function main(): Promise<void> {
  const args = parseArgs({
    options: {
      entries: { type: 'string', default: 'benchmark/corpus/data/entries.ndjson' },
      decisions: { type: 'string', default: 'benchmark/corpus/state/decisions.ndjson' },
      events: { type: 'string', default: 'benchmark/corpus/validation/events.ndjson' },
      taxonomy: { type: 'string', default: 'benchmark/corpus/taxonomy.json' },
      sources: { type: 'string', default: 'benchmark/corpus/sources.json' },
      output: { type: 'string', default: 'benchmark/corpus/generated/stealth-urls.ndjson' },
      csv: { type: 'string', default: 'benchmark/corpus/generated/stealth-urls.csv' },
      coverage: { type: 'string', default: 'benchmark/corpus/generated/coverage.json' },
      version: { type: 'string', default: 'benchmark/corpus/generated/version.json' },
      review: { type: 'string', default: 'benchmark/corpus/generated/review-queue.ndjson' },
      'versions-dir': { type: 'string', default: 'benchmark/corpus/versions' },
      release: { type: 'boolean', default: false },
    },
  });
  const [entries, decisions, validations, taxonomy, sources] = await Promise.all([
    readEntries(args.values.entries!),
    readDecisions(args.values.decisions!),
    readValidationEvents(args.values.events!),
    loadTaxonomy(args.values.taxonomy!),
    readFile(args.values.sources!, 'utf8').then((value) => JSON.parse(value) as SourceManifest),
  ]);
  const sourceIds = new Set(sources.sources.map(({ id }) => id));
  for (const entry of entries) {
    for (const provenance of entry.provenance) {
      if (!sourceIds.has(provenance.sourceId))
        throw new Error(`${entry.id}: unknown provenance source ${provenance.sourceId}`);
    }
  }
  const rendered = renderCorpusArtifacts(entries, decisions, validations, taxonomy, sources);

  await Promise.all([
    atomicWrite(args.values.output!, rendered.materialized),
    atomicWrite(args.values.csv!, rendered.csv),
    atomicWrite(args.values.coverage!, rendered.coverage),
    atomicWrite(args.values.version!, rendered.version),
    atomicWrite(args.values.review!, rendered.review),
  ]);
  if (args.values.release) {
    const releaseDir = `${args.values['versions-dir']}/${rendered.corpusVersion}`;
    await mkdir(releaseDir, { recursive: true });
    await Promise.all([
      writeImmutable(`${releaseDir}/entries.ndjson`, rendered.entries),
      writeImmutable(`${releaseDir}/decisions.ndjson`, rendered.decisions),
      writeImmutable(`${releaseDir}/validation-events.ndjson`, rendered.validations),
      writeImmutable(`${releaseDir}/taxonomy.json`, rendered.taxonomy),
      writeImmutable(`${releaseDir}/sources.json`, rendered.sources),
      writeImmutable(`${releaseDir}/version.json`, rendered.version),
    ]);
  }
  console.log(JSON.stringify({ corpusVersion: rendered.corpusVersion, coverage: rendered.coverageObject }, null, 2));
}

if (process.argv[1] && basename(fileURLToPath(import.meta.url)) === basename(process.argv[1])) await main();
