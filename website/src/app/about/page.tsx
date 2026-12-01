import { MethodologySection } from '@/components/Sections';
import { buildRegionalSummary } from '@/lib/aggregate';
import { loadPricing, loadTrack1Releases } from '@/lib/loader';
import { fmtDate } from '@/lib/format';

export const metadata = { title: 'About · Automated Browser Benchmark', alternates: { canonical: '/about/' } };

/** About: a short, project-wide explanation of the benchmark methodology. */
export default function AboutPage() {
  const runs = loadTrack1Releases();
  const latest = runs[0];
  if (!latest) {
    return (
      <div className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <header className="pt-14 pb-8 sm:pt-16">
          <h1 className="font-display text-3xl text-ink sm:text-4xl">How the benchmark works</h1>
          <p className="mt-2 max-w-3xl text-base leading-relaxed text-ink-2">
            The methodology and versioned inputs are available now. The first public result will be the validated
            October run.
          </p>
        </header>
      </div>
    );
  }
  const monthRuns = runs.filter((run) => run.meta.timestamp.slice(0, 7) === latest.meta.timestamp.slice(0, 7));
  const summary = buildRegionalSummary(latest, monthRuns, loadPricing());
  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <header className="pt-14 pb-8 sm:pt-16">
        <h1 className="font-display text-3xl text-ink sm:text-4xl">How the benchmark works</h1>
        <p className="mt-2 max-w-3xl text-base leading-relaxed text-ink-2">
          What the Automated Browser Benchmark tests, how a run works, and how to read the results without
          over-interpreting them.
        </p>
        <p className="mt-3 text-sm text-ink-3">
          Latest published infrastructure run: <span className="num text-ink-2">{fmtDate(summary.meta.timestamp)}</span>
        </p>
      </header>
      <MethodologySection
        summary={{
          meta: summary.meta,
          protectedMeasuredFrom: summary.protectedMeasuredFrom,
          providers: summary.providers,
          targetCounts: summary.targetCounts,
        }}
      />
    </div>
  );
}
