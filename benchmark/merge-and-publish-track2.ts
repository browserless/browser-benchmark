// Merge and publish Track 2 shards. Usage: npm run benchmark:merge-track2 -- <shard1.jsonl> <shard2.jsonl> ...
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mergeTrack2Shards, type Track2Shard } from './track2-merge.js';
import { createResultsWriter } from './results.js';
import type { Track2Row } from '../shared/results-schema.js';

function readShardFile(path: string): Track2Shard {
  const values: unknown[] = [];
  const lines = readFileSync(path, 'utf8').split('\n');
  if (lines.at(-1) === '') lines.pop();
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) throw new Error(`${path}:${index + 1}: unexpected blank line`);
    try {
      values.push(JSON.parse(line) as unknown);
    } catch {
      throw new Error(`${path}:${index + 1}: invalid JSON`);
    }
  }
  if (values.length === 0) throw new Error(`${path}: expected a Track 2 run_metadata header`);
  return { source: path, header: values[0], rows: values.slice(1) };
}

function assertMergerCheckout(producerGitSha: string): void {
  let checkoutSha: string;
  try {
    checkoutSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    throw new Error('Cannot read the Track 2 merger checkout HEAD');
  }
  let status: string;
  try {
    status = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
  } catch {
    throw new Error('Cannot verify that the Track 2 merger checkout is clean');
  }
  if (status) throw new Error('Track 2 merger checkout must be clean before results are written');
  if (checkoutSha !== producerGitSha) {
    throw new Error(`Track 2 merger checkout HEAD ${checkoutSha} does not match producer ${producerGitSha}`);
  }
}

function main(): void {
  const paths = process.argv.slice(2);
  if (paths.length === 0) {
    console.error('Usage: npm run benchmark:merge-track2 -- <shard1.jsonl> <shard2.jsonl> ...');
    process.exit(1);
  }

  const parsed = paths.map(readShardFile);
  const merged = mergeTrack2Shards(parsed);
  assertMergerCheckout(merged.metadata.gitSha);

  const writer = createResultsWriter<Track2Row>('track2', {
    runId: merged.metadata.runId,
    taskSetSchemaVersion: merged.metadata.taskSetSchemaVersion,
    trialsPerTask: merged.metadata.trialsPerTask,
    selectedHarnesses: merged.metadata.selectedHarnesses,
    region: merged.metadata.region,
    browserlessWsEndpoint: merged.metadata.browserlessWsEndpoint,
    mergedFromShardCount: merged.metadata.mergedFromShardCount,
    tasks: merged.tasks,
  });
  for (const row of merged.rows) writer.writeRow(row);
  console.log(`Merged ${paths.length} shards -> ${writer.path}`);

  const publishScript = join(dirname(fileURLToPath(import.meta.url)), 'publish-results.ts');
  execFileSync('npx', ['tsx', publishScript, writer.path], { stdio: 'inherit' });
}

main();
