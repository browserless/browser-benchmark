import { Dashboard } from '@/components/Dashboard';
import { PageHeading } from '@/components/PageHeading';
import { loadTrackRuns } from '@/lib/loader';
import { pageSocial } from '@/lib/metadata';
import { withoutRows } from '@/lib/summary-data';
import { homepageStructuredData } from '@/lib/structured-data';
import { buildBenchmarkVersions, defaultView } from '@/lib/versions';

const HOME_TITLE = 'Cloud Browser Benchmark: Speed, Reliability & Cost';
const HOME_DESCRIPTION =
  'Compare automated and cloud browser providers on reliability, anti-bot bypass, speed, concurrency, and cost. Explore reproducible benchmarks with raw data.';

export const metadata = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  alternates: { canonical: '/' },
  ...pageSocial({ title: HOME_TITLE, description: HOME_DESCRIPTION, path: '/' }),
};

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
          <h1 className="font-display text-4xl text-ink sm:text-5xl">Cloud Browser Benchmark</h1>
          <p className="mt-3 max-w-2xl text-lg text-ink-2 sm:text-xl">An open comparison of browser automation tools</p>
        </header>
        <section className="mt-8 rounded-lg border border-line bg-surface px-6 py-12 text-center">
          <PageHeading label="October results are being prepared" className="font-display text-xl text-ink" />
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-ink-2">
            Results will appear here only after the complete regional run passes validation, redaction, and provenance
            checks.
          </p>
        </section>
      </main>
    );
  }
  const versions = buildBenchmarkVersions();
  const initial = defaultView(versions);
  const structuredData = homepageStructuredData({ summary: initial.summary, versions });
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
      />
      <Dashboard
        versions={versions.map((version) => ({
          id: version.id,
          label: version.label,
          regions: version.regions.map(({ region }) => region),
        }))}
        initial={{ versionId: initial.versionId, region: initial.region, summary: withoutRows(initial.summary) }}
      />
    </>
  );
}
