// Shared results-persistence helper: writes a JSONL file under results/ (run-metadata header, then one row per reportRow() call) — an on-disk record that survives after stdout scrolls away.
import { appendFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { resolveRegion } from './region.js';
import { resolveGitDirty } from './git-provenance.js';
import { runMetadataSchema, track1RowSchema, track2RowSchema } from '../shared/results-schema.js';

// Root npm scripts run in the repository checkout. When Git is unavailable, provenance is explicitly unknown.
function resolveGitSha(): string | null {
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

export interface ResultsWriter<Row> {
  path: string;
  writeRow: (row: Row) => void;
}

export function createResultsWriter<Row>(
  track: 'track1' | 'track2',
  metadata: Record<string, unknown>,
  baseDir = 'results',
): ResultsWriter<Row> {
  mkdirSync(baseDir, { recursive: true });
  const timestamp = new Date().toISOString();
  const path = join(baseDir, `${track}-${timestamp.replace(/[:.]/g, '-')}.jsonl`);
  const header = {
    type: 'run_metadata',
    track,
    timestamp,
    gitSha: resolveGitSha(),
    gitDirty: resolveGitDirty(),
    gitDirtyScope: 'source-and-inputs-v1',
    nodeVersion: process.version,
    // Resolved here (not passed in per entry point) so both tracks can't drift on it or forget it — see region.ts.
    region: resolveRegion(),
    ...metadata,
  };
  runMetadataSchema.parse(header);
  appendFileSync(path, JSON.stringify(header) + '\n');
  const rowSchema = track === 'track1' ? track1RowSchema : track2RowSchema;
  return {
    path,
    writeRow: (row) => {
      const persisted = JSON.parse(JSON.stringify(row)) as unknown;
      rowSchema.parse(persisted);
      appendFileSync(path, JSON.stringify(persisted) + '\n');
    },
  };
}
