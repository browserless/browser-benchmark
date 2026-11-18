import { Dashboard, type BenchmarkVersion } from '@/components/Dashboard';
import { buildRegionalSummary, historyEntry } from '@/lib/aggregate';
import { loadPricing, loadTrackRuns, loadTrack1Releases, prioritizeTrack1Runs } from '@/lib/loader';
import type { RunFile } from '../../../shared/results-schema';

export const metadata = { alternates: { canonical: '/' } };

/**
 * Track 1; Infrastructure. Statically exported: runs are parsed, validated,
 * and aggregated at build time; the client receives the precomputed summary.
 */
export default function Home() {
  const chronologicalRuns = loadTrackRuns('track1');
  if (chronologicalRuns.length === 0) {
    return (
      <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <header className="pt-14 pb-6 sm:pt-16">
          <h1 className="font-display text-4xl text-ink sm:text-5xl">Automated Browser Benchmark</h1>
          <p className="mt-3 max-w-2xl text-lg text-ink-2 sm:text-xl">An open comparison of browser automation tools</p>
        </header>
        <section className="mt-8 rounded-lg border border-line bg-surface px-6 py-12 text-center">
          <h2 className="font-display text-xl text-ink">October results are being prepared</h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-ink-2">
            Results will appear here only after the complete regional run passes validation, redaction, and provenance
            checks.
          </p>
        </section>
      </main>
    );
  }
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
  const versions: BenchmarkVersion[] = months.map((month) => ({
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
  return <Dashboard versions={versions} />;
}
