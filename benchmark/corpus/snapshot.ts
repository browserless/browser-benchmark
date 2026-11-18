import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { objectHash } from './io.js';
import { monthlySnapshotSchema, type MonthlySnapshot } from './schema.js';
import { activeCategories, loadTaxonomy } from './taxonomy.js';

export function verifyMonthlySnapshot(value: unknown): MonthlySnapshot {
  const snapshot = monthlySnapshotSchema.parse(value);
  const { snapshotHash, ...content } = snapshot;
  const actualHash = objectHash(content);
  if (actualHash !== snapshotHash) {
    throw new Error(`snapshot hash mismatch: expected ${snapshotHash}, computed ${actualHash}`);
  }

  const ids = snapshot.targets.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) throw new Error('snapshot contains duplicate target IDs');
  const urls = snapshot.targets.map(({ url }) => url);
  if (new Set(urls).size !== urls.length) throw new Error('snapshot contains duplicate target URLs');

  const actualCounts = Object.fromEntries(
    [...new Set(snapshot.targets.map(({ category }) => category))]
      .sort()
      .map((category) => [category, snapshot.targets.filter((target) => target.category === category).length]),
  );
  const expectedEntries = Object.entries(snapshot.categoryCounts).sort(([left], [right]) => left.localeCompare(right));
  if (JSON.stringify(Object.entries(actualCounts)) !== JSON.stringify(expectedEntries)) {
    throw new Error('snapshot categoryCounts do not match its targets');
  }
  const invalidQuota = Object.entries(actualCounts).find(([, count]) => count !== snapshot.perCategory);
  if (invalidQuota) {
    throw new Error(
      `snapshot category ${invalidQuota[0]} has ${invalidQuota[1]} targets; expected ${snapshot.perCategory}`,
    );
  }
  return snapshot;
}

export function verifyProductionMonthlySnapshot(
  value: unknown,
  expectedCategories: readonly string[],
): MonthlySnapshot {
  const snapshot = verifyMonthlySnapshot(value);
  const categories = Object.keys(snapshot.categoryCounts).sort();
  const expected = [...new Set(expectedCategories)].sort();
  if (snapshot.perCategory !== 5 || expected.length === 0) {
    throw new Error('production snapshots require a non-empty fixed quota of 5 targets per category');
  }
  const missing = expected.filter((category) => !categories.includes(category));
  const unexpected = categories.filter((category) => !expected.includes(category));
  if (missing.length || unexpected.length) {
    throw new Error(
      `production snapshot category mismatch: missing [${missing.join(', ')}], unexpected [${unexpected.join(', ')}]`,
    );
  }
  const shortCategory = categories.find((category) => snapshot.categoryCounts[category] !== 5);
  if (shortCategory) throw new Error(`production snapshot category ${shortCategory} does not contain 5 targets`);
  return snapshot;
}

/** Resolve active categories only from a taxonomy committed to by the snapshot hash. */
export async function resolveSnapshotActiveCategories(
  snapshot: MonthlySnapshot,
  taxonomyPath = 'benchmark/corpus/taxonomy.json',
  versionsDir = 'benchmark/corpus/versions',
): Promise<string[]> {
  const paths = [taxonomyPath];
  try {
    const versions = await readdir(versionsDir, { withFileTypes: true });
    paths.push(
      ...versions.filter((entry) => entry.isDirectory()).map((entry) => join(versionsDir, entry.name, 'taxonomy.json')),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  for (const path of [...new Set(paths)]) {
    try {
      const taxonomy = await loadTaxonomy(path);
      if (objectHash(taxonomy) === snapshot.taxonomyHash) {
        return activeCategories(taxonomy).map(({ id }) => id);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  throw new Error(`no trusted taxonomy matches snapshot taxonomy hash ${snapshot.taxonomyHash}`);
}

export async function readMonthlySnapshot(path: string): Promise<MonthlySnapshot> {
  return verifyMonthlySnapshot(JSON.parse(await readFile(path, 'utf8')));
}
