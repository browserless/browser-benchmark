import { MethodologySection } from '@/components/Sections';
import { fmtDate, formatRunnerRegion, publishedRunTimestamp } from '@/lib/format';
import { pageSocial } from '@/lib/metadata';
import { buildBenchmarkVersions, defaultView } from '@/lib/versions';

const ABOUT_TITLE = 'Cloud Browser Benchmark: How It Works & What We Measure';
const ABOUT_DESCRIPTION =
  'How the Cloud Browser Benchmark measures managed browser providers: Track 1 infrastructure tests, Track 2 agent tasks, scoring rules, regional runs, and how to reproduce a published result.';

export const metadata = {
  title: ABOUT_TITLE,
  description: ABOUT_DESCRIPTION,
  alternates: { canonical: '/about/' },
  ...pageSocial({ title: ABOUT_TITLE, description: ABOUT_DESCRIPTION, path: '/about/' }),
};

/** About: a short, project-wide explanation of the benchmark methodology. */
export default function AboutPage() {
  const versions = buildBenchmarkVersions();
  if (versions.length === 0) {
    return (
      <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <header className="pt-14 pb-8 sm:pt-16">
          <h1 className="font-display text-3xl text-ink sm:text-4xl">How the Cloud Browser Benchmark works</h1>
          <p className="mt-2 max-w-3xl text-base leading-relaxed text-ink-2">
            The methodology and versioned inputs are available now. The first public result will be the validated
            October run.
          </p>
        </header>
      </main>
    );
  }
  const { summary } = defaultView(versions);
  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <header className="pt-14 pb-8 sm:pt-16">
        <h1 className="font-display text-3xl text-ink sm:text-4xl">How the Cloud Browser Benchmark works</h1>
        <p className="mt-2 max-w-3xl text-base leading-relaxed text-ink-2">
          What the Cloud Browser Benchmark tests, how a run works, and how to read the results without over-interpreting
          them.
        </p>
        <p className="mt-3 text-sm text-ink-3">
          Latest published infrastructure run:{' '}
          <span className="num text-ink-2">{fmtDate(publishedRunTimestamp(summary.meta))}</span>
          {' · '}
          {formatRunnerRegion(summary.meta.region)}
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
    </main>
  );
}
