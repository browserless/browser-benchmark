import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { resolveSnapshotActiveCategories, verifyMonthlySnapshot, verifyProductionMonthlySnapshot } from './snapshot.js';

const args = parseArgs({
  allowPositionals: true,
  options: {
    production: { type: 'boolean', default: false },
    taxonomy: { type: 'string', default: 'benchmark/corpus/taxonomy.json' },
    'versions-dir': { type: 'string', default: 'benchmark/corpus/versions' },
  },
});
const path = args.positionals[0];
if (!path) throw new Error('usage: corpus:verify-snapshot [--production] <snapshot.json>');
const value: unknown = JSON.parse(await readFile(path, 'utf8'));
const parsed = verifyMonthlySnapshot(value);
const snapshot = args.values.production
  ? verifyProductionMonthlySnapshot(
      parsed,
      await resolveSnapshotActiveCategories(parsed, args.values.taxonomy, args.values['versions-dir']),
    )
  : parsed;
console.log(
  JSON.stringify({
    month: snapshot.month,
    snapshotHash: snapshot.snapshotHash,
    corpusVersion: snapshot.corpusVersion,
    targets: snapshot.targets.length,
    categoryCounts: snapshot.categoryCounts,
  }),
);
