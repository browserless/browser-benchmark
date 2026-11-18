// Maintains official_results/manifest.json (all published runs) and latest.json (newest filename per track) — the Leaderboard site reads these instead of listing the directory.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { manifestEntrySchema, manifestSchema, type ManifestEntry } from '../shared/results-schema.js';

export function readManifest(baseDir = 'official_results'): ManifestEntry[] {
  const path = join(baseDir, 'manifest.json');
  if (!existsSync(path)) return [];
  return manifestSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

// Recomputed from the full manifest, not entry order, so publishing an older backfilled run can't overwrite a newer latest pointer.
export function addToManifestAndWriteLatest(entry: ManifestEntry, baseDir = 'official_results'): ManifestEntry[] {
  manifestEntrySchema.parse(entry);
  const manifest = readManifest(baseDir);
  manifest.push(entry);
  const sorted = [...manifest].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  writeFileSync(join(baseDir, 'manifest.json'), JSON.stringify(sorted, null, 2) + '\n');

  const latest = {
    track1: sorted.find((e) => e.track === 'track1')?.filename ?? null,
    track2: sorted.find((e) => e.track === 'track2')?.filename ?? null,
  };
  writeFileSync(join(baseDir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n');
  return sorted;
}
