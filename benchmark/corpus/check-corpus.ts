import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { renderCorpusArtifacts, type SourceManifest } from './build-corpus.js';
import { assertCorpusInvariants, readDecisions, readEntries, readValidationEvents } from './io.js';
import { loadTaxonomy } from './taxonomy.js';

async function main(): Promise<void> {
  const args = parseArgs({
    options: {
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
      strict: { type: 'boolean', default: false },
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
  const materialized = assertCorpusInvariants(entries, decisions, validations, taxonomy, {
    minimumEligible: args.values.strict ? 1_000 : undefined,
    enforceCategoryMinimums: args.values.strict,
    requireFreshValidation: args.values.strict,
  });
  const expected = renderCorpusArtifacts(entries, decisions, validations, taxonomy, sources);
  const [checkedInCorpus, checkedInCsv, checkedInCoverage, checkedInVersion, checkedInReview] = await Promise.all([
    readFile(args.values.corpus!, 'utf8'),
    readFile(args.values.csv!, 'utf8'),
    readFile(args.values.coverage!, 'utf8'),
    readFile(args.values.version!, 'utf8'),
    readFile(args.values.review!, 'utf8'),
  ]);
  for (const [path, actual, wanted] of [
    [args.values.corpus!, checkedInCorpus, expected.materialized],
    [args.values.csv!, checkedInCsv, expected.csv],
    [args.values.coverage!, checkedInCoverage, expected.coverage],
    [args.values.version!, checkedInVersion, expected.version],
    [args.values.review!, checkedInReview, expected.review],
  ]) {
    if (actual !== wanted) throw new Error(`${path} is stale; run corpus:build`);
  }
  const eligible = materialized.filter(({ status }) => status === 'eligible');
  console.log(
    JSON.stringify(
      {
        strict: args.values.strict,
        entries: materialized.length,
        eligible: eligible.length,
        registrableDomains: new Set(materialized.map(({ domain }) => domain)).size,
        corpusVersion: expected.corpusVersion,
        categories: Object.fromEntries(
          taxonomy.categories.map((category) => [
            category.id,
            {
              total: materialized.filter(({ vendor }) => vendor === category.id).length,
              eligible: eligible.filter(({ vendor }) => vendor === category.id).length,
              minimumEligible: category.minimumEligible,
            },
          ]),
        ),
      },
      null,
      2,
    ),
  );
}

await main();
