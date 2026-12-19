import { HARNESS_REPO_URL } from '@/config';
import type { Summary } from '@/lib/aggregate';
import { fmtDate, formatRunnerRegion } from '@/lib/format';
import { SITE_URL } from '@/lib/site';
import type { BenchmarkVersionData } from '@/lib/versions';

const LICENSE_URL = 'https://spdx.org/licenses/MIT.html';
const ORGANIZATION = {
  '@type': 'Organization',
  name: 'Browserless',
  url: 'https://www.browserless.io',
} as const;

/** Homepage JSON-LD: site identity plus the published Track 1 dataset. FAQPage stays on the FAQ section. */
export function homepageStructuredData({ summary, versions }: { summary: Summary; versions: BenchmarkVersionData[] }) {
  const month = versions[0];
  const regions = (month?.regions ?? [{ region: summary.meta.region }]).map((entry) =>
    formatRunnerRegion(entry.region),
  );
  const resultFiles = (summary.history ?? [])
    .filter((entry) => entry.timestamp.slice(0, 7) === summary.meta.timestamp.slice(0, 7))
    .map((entry) => `${HARNESS_REPO_URL}/blob/main/official_results/${entry.fileName}`);

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: 'Cloud Browser Benchmark',
        url: `${SITE_URL}/`,
        description:
          'Compare automated and cloud browser providers on reliability, anti-bot bypass, speed, concurrency, and cost.',
        publisher: ORGANIZATION,
      },
      {
        '@type': 'Organization',
        name: 'Browserless',
        url: 'https://www.browserless.io',
      },
      {
        '@type': 'Dataset',
        name: 'Cloud Browser Benchmark Track 1 infrastructure results',
        description: `Published Track 1 browser infrastructure measurements from ${fmtDate(summary.meta.timestamp)} in ${formatRunnerRegion(summary.meta.region)}, covering reliability, anti-bot bypass, speed, concurrency, and cost. Browserless maintains the benchmark and is also measured.`,
        url: `${SITE_URL}/`,
        license: LICENSE_URL,
        creator: ORGANIZATION,
        isAccessibleForFree: true,
        dateModified: summary.meta.timestamp,
        spatialCoverage: regions,
        measurementTechnique:
          'Repeated browser sessions across baseline and antibot-protected web targets, scored from committed raw results',
        variableMeasured: [
          'Protected-site bypass rate',
          'Infrastructure failure rate',
          'Session completion rate',
          'Session ready latency',
          'Navigation latency',
          'Full round trip latency',
          'Latency consistency',
          'Projected cost per 1,000 sessions',
          'List price per browser hour',
        ],
        distribution: [
          {
            '@type': 'DataDownload',
            encodingFormat: 'application/x-ndjson',
            contentUrl: `${HARNESS_REPO_URL}/tree/main/official_results`,
          },
          ...resultFiles.map((contentUrl) => ({
            '@type': 'DataDownload',
            encodingFormat: 'application/x-ndjson',
            contentUrl,
          })),
        ],
        isBasedOn: HARNESS_REPO_URL,
      },
    ],
  };
}
