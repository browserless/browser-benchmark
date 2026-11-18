// Validates, sanitizes and publishes clean benchmark runs.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { addToManifestAndWriteLatest } from './manifest.js';
import { parsePersistedRun } from '../shared/results-schema.js';
import { sanitizeRunForPublication } from '../shared/public-redaction.js';
import { reviewedPublicationMetadata } from './publication-provenance.js';

function main(): void {
  const path = process.argv[2];
  if (!path) {
    console.error('Usage: npm run benchmark:publish -- <results/*.jsonl>');
    process.exit(1);
  }

  let parsed;
  const content = readFileSync(path, 'utf8');
  try {
    parsed = parsePersistedRun(path, content);
  } catch (error) {
    console.error(`${path} is not a valid results file: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  let header;
  try {
    header = reviewedPublicationMetadata(parsed.metadata);
  } catch (error) {
    console.error(`Refusing to publish ${path}: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }

  const filename = basename(path);
  const dest = join('official_results', filename);
  if (existsSync(dest)) {
    console.error(`Refusing to publish: ${dest} already exists. Remove it first if you really mean to replace it.`);
    process.exit(1);
  }
  const publicContent = sanitizeRunForPublication(header, parsed.rows);
  const sha256 = createHash('sha256').update(publicContent).digest('hex');
  writeFileSync(dest, publicContent, { flag: 'wx' });
  addToManifestAndWriteLatest({
    track: header.track,
    filename,
    timestamp: header.timestamp,
    gitSha: header.gitSha,
    sha256,
  });

  console.log(`Published ${path} -> ${dest} (git ${header.gitSha?.slice(0, 7) ?? 'unknown'}, sha256 ${sha256})`);
  console.log(`Updated official_results/manifest.json and latest.json`);
}

main();
