import { createHash } from 'node:crypto';
import { mkdir, open, readdir, readFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { objectHash, readCorpus } from './io.js';
import {
  SAMPLER_VERSION,
  SNAPSHOT_SCHEMA_VERSION,
  monthlySnapshotSchema,
  type MaterializedTarget,
  type MonthlySnapshot,
} from './schema.js';
import { activeCategories, loadTaxonomy } from './taxonomy.js';
import { verifyMonthlySnapshot } from './snapshot.js';

interface SampleOptions {
  month: string;
  seed?: string;
  perCategory?: number;
  generatedAt?: string;
  recentSnapshots?: MonthlySnapshot[];
  recentMonths?: number;
  categories?: string[];
  corpusVersion?: string;
  taxonomyHash?: string;
}

const NON_CONTENT_ASSERTIONS = new Set(['javascript is disabled']);

function hasCompleteContentEvidence(
  entry: MaterializedTarget,
): entry is MaterializedTarget & { containsText: string; lastValidationId: string } {
  const assertion = entry.containsText
    ?.trim()
    .toLowerCase()
    .replace(/\p{P}+$/gu, '')
    .trim();
  return Boolean(assertion && entry.lastValidationId && !NON_CONTENT_ASSERTIONS.has(assertion));
}

function stableScore(seed: string, category: string, id: string): string {
  return createHash('sha256').update(`${seed}:${category}:${id}`).digest('hex');
}

function selectDomainDiverse<T extends MaterializedTarget>(ordered: T[], recentIds: Set<string>, count: number): T[] {
  const preferred = [
    ...ordered.filter(({ id }) => !recentIds.has(id)),
    ...ordered.filter(({ id }) => recentIds.has(id)),
  ];
  const selected: T[] = [];
  const selectedIds = new Set<string>();
  const selectedDomains = new Set<string>();
  for (const entry of preferred) {
    if (selectedDomains.has(entry.domain)) continue;
    selected.push(entry);
    selectedIds.add(entry.id);
    selectedDomains.add(entry.domain);
    if (selected.length === count) return selected;
  }
  for (const entry of preferred) {
    if (selectedIds.has(entry.id)) continue;
    selected.push(entry);
    if (selected.length === count) return selected;
  }
  return selected;
}

export function sampleMonthly(entries: MaterializedTarget[], options: SampleOptions): MonthlySnapshot {
  const perCategory = options.perCategory ?? 5;
  if (!Number.isInteger(perCategory) || perCategory < 3 || perCategory > 5) {
    throw new Error(`perCategory must be an integer from 3 through 5, got ${perCategory}`);
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(options.month)) throw new Error(`Invalid month: ${options.month}`);
  const corpusVersion = options.corpusVersion ?? objectHash(entries);
  const taxonomyHash =
    options.taxonomyHash ?? objectHash(options.categories ?? [...new Set(entries.map(({ vendor }) => vendor))]);
  const seed = options.seed ?? createHash('sha256').update(`${options.month}:${corpusVersion}`).digest('hex');
  const categories = options.categories ?? [...new Set(entries.map(({ vendor }) => vendor))].sort();
  const recentIds = new Set(
    [...(options.recentSnapshots ?? [])]
      .filter((snapshot) => snapshot.month < options.month)
      .sort((a, b) => b.month.localeCompare(a.month))
      .slice(0, options.recentMonths ?? 6)
      .flatMap((snapshot) => snapshot.targets.map(({ id }) => id)),
  );

  const targets: MonthlySnapshot['targets'] = [];
  for (const category of categories) {
    const pool = entries
      .filter((entry) => entry.vendor === category && entry.status === 'eligible')
      .filter(hasCompleteContentEvidence);
    if (pool.length < perCategory)
      throw new Error(
        `${category} has ${pool.length} eligible targets with complete content evidence; ${perCategory} are required`,
      );
    const ordered = [...pool].sort((a, b) =>
      stableScore(seed, category, a.id).localeCompare(stableScore(seed, category, b.id)),
    );
    for (const entry of selectDomainDiverse(ordered, recentIds, perCategory)) {
      targets.push({
        id: entry.id,
        url: entry.url,
        domain: entry.domain,
        category: entry.vendor,
        mechanisms: entry.mechanisms,
        containsText: entry.containsText,
        validationId: entry.lastValidationId,
      });
    }
  }
  const generatedAt =
    options.generatedAt ??
    entries
      .map(({ lastVerifiedAt }) => lastVerifiedAt)
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1) ??
    `${options.month}-01T00:00:00.000Z`;
  const categoryCounts = Object.fromEntries(
    categories.map((category) => [category, targets.filter((target) => target.category === category).length]),
  );
  const snapshotContent = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    samplerVersion: SAMPLER_VERSION,
    month: options.month,
    seed,
    corpusVersion,
    taxonomyHash,
    generatedAt,
    perCategory,
    categoryCounts,
    targets,
  };
  return monthlySnapshotSchema.parse({
    ...snapshotContent,
    snapshotHash: objectHash(snapshotContent),
  });
}

export async function readRecentSnapshots(path: string): Promise<MonthlySnapshot[]> {
  let names: string[];
  try {
    names = await readdir(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return Promise.all(
    names
      .filter((name) => /^\d{4}-\d{2}\.json$/.test(name))
      .map(async (name) => verifyMonthlySnapshot(JSON.parse(await readFile(`${path}/${name}`, 'utf8')))),
  );
}

export async function writeImmutable(path: string, snapshot: MonthlySnapshot): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const content = `${JSON.stringify(snapshot, null, 2)}\n`;
  try {
    const handle = await open(path, 'wx');
    try {
      await handle.writeFile(content);
    } finally {
      await handle.close();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if ((await readFile(path, 'utf8')) !== content) {
      throw new Error(`snapshot already exists with different content: ${path}`, { cause: error });
    }
  }
}

async function main(): Promise<void> {
  const args = parseArgs({
    options: {
      corpus: { type: 'string', default: 'benchmark/corpus/generated/stealth-urls.ndjson' },
      taxonomy: { type: 'string', default: 'benchmark/corpus/taxonomy.json' },
      version: { type: 'string', default: 'benchmark/corpus/generated/version.json' },
      month: { type: 'string' },
      seed: { type: 'string' },
      'per-category': { type: 'string', default: '5' },
      'per-vendor': { type: 'string' },
      'snapshots-dir': { type: 'string', default: 'benchmark/corpus/snapshots' },
      output: { type: 'string' },
    },
  });
  if (!args.values.month) throw new Error('--month is required (YYYY-MM)');
  const [entries, recentSnapshots, taxonomy, version] = await Promise.all([
    readCorpus(args.values.corpus!),
    readRecentSnapshots(args.values['snapshots-dir']!),
    loadTaxonomy(args.values.taxonomy!),
    readFile(args.values.version!, 'utf8').then(
      (value) => JSON.parse(value) as { corpusVersion: string; taxonomyHash: string },
    ),
  ]);
  const snapshot = sampleMonthly(entries, {
    month: args.values.month,
    seed: args.values.seed,
    perCategory: Number(args.values['per-vendor'] ?? args.values['per-category']),
    recentSnapshots,
    categories: activeCategories(taxonomy).map(({ id }) => id),
    corpusVersion: version.corpusVersion,
    taxonomyHash: version.taxonomyHash,
  });
  const output = args.values.output ?? `${args.values['snapshots-dir']}/${args.values.month}.json`;
  await writeImmutable(output, snapshot);
  console.log(
    `${output}: ${snapshot.targets.length} targets, snapshot ${snapshot.snapshotHash}, corpus ${snapshot.corpusVersion}`,
  );
}

if (process.argv[1] && basename(fileURLToPath(import.meta.url)) === basename(process.argv[1])) await main();
