import { buildRegionalSummary, historyEntry, type Summary } from './aggregate';
import { loadPricing, loadTrackRuns, loadTrack1Releases, prioritizeTrack1Runs } from './loader';
import { DEFAULT_REGION } from './summary-data';
import type { RunFile } from '../../../shared/results-schema';

export interface BenchmarkVersionData {
  id: string;
  label: string;
  regions: { region: string; summary: Summary }[];
}

/**
 * Every published Track 1 month with one summary per region. The preferred
 * complete run's month comes first, then the rest newest first.
 * Shared by the homepage and the prebuild step that writes the per-view JSON,
 * so both always describe the same views.
 */
export function buildBenchmarkVersions(): BenchmarkVersionData[] {
  const chronologicalRuns = loadTrackRuns('track1');
  if (chronologicalRuns.length === 0) return [];
  const runs = prioritizeTrack1Runs(loadTrack1Releases());
  const pricing = loadPricing();
  const history = chronologicalRuns.map(historyEntry);
  const monthFormatter = new Intl.DateTimeFormat('en', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const months: { id: string; label: string; runs: { region: string; run: RunFile }[] }[] = [];
  for (const run of runs) {
    const id = run.meta.timestamp.slice(0, 7);
    let month = months.find((m) => m.id === id);
    if (!month) {
      month = { id, label: monthFormatter.format(new Date(run.meta.timestamp)), runs: [] };
      months.push(month);
    }
    // The preferred complete run claims its slot first; remaining runs retain newest-first order.
    if (!month.runs.some((entry) => entry.region === run.meta.region)) {
      month.runs.push({ region: run.meta.region, run });
    }
  }
  return months.map((month) => ({
    id: month.id,
    label: month.label,
    regions: month.runs.map(({ region, run }) => ({
      region,
      summary: {
        ...buildRegionalSummary(
          run,
          month.runs.map((entry) => entry.run),
          pricing,
        ),
        history,
      },
    })),
  }));
}

/**
 * The view the homepage shows with no query string: the month of the preferred
 * complete run (`prioritizeTrack1Runs` puts it first, so a newer partial month
 * does not become the default), us-west when that month has a run.
 */
export function defaultView(versions: BenchmarkVersionData[]): { versionId: string; region: string; summary: Summary } {
  const version = versions[0];
  const entry = version.regions.find((r) => r.region === DEFAULT_REGION) ?? version.regions[0];
  return { versionId: version.id, region: entry.region, summary: entry.summary };
}
