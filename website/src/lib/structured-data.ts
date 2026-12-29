import { HARNESS_REPO_URL } from '@/config';
import type { Summary } from '@/lib/aggregate';
import { fmtDate, formatRunnerRegion } from '@/lib/format';
import { SITE_URL } from '@/lib/site';
import type { BenchmarkVersionData } from '@/lib/versions';

const LICENSE_URL = 'https://spdx.org/licenses/MIT.html';
export const BENCHMARK_ORGANIZATION = {
  '@type': 'Organization',
  name: 'Browserless',
  url: 'https://www.browserless.io',
} as const;
const ORGANIZATION = BENCHMARK_ORGANIZATION;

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

export function compareIndexStructuredData({
  title,
  description,
  pairs,
  featureChecked,
}: {
  title: string;
  description: string;
  pairs: { name: string; url: string }[];
  featureChecked: string | null;
}) {
  const pageUrl = `${SITE_URL}/compare/`;
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'CollectionPage',
      name: title,
      description,
      url: pageUrl,
      isPartOf: { '@type': 'WebSite', name: 'Cloud Browser Benchmark', url: `${SITE_URL}/` },
      publisher: ORGANIZATION,
      breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
      mainEntity: {
        '@type': 'ItemList',
        name: 'Provider comparisons',
        numberOfItems: pairs.length,
        itemListElement: pairs.map((pair, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: pair.name,
          url: pair.url,
        })),
      },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${pageUrl}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'Compare', item: pageUrl },
      ],
    },
    ORGANIZATION,
  ];
  if (featureChecked) {
    graph.push({
      '@type': 'Dataset',
      name: 'Cloud Browser Benchmark feature matrix',
      description: `Every provider's features, from its own docs and pricing pages. Each entry links to its source. Unknown means no statement was found. Feature entries were last checked on ${fmtDate(featureChecked)}.`,
      url: `${pageUrl}#matrix`,
      creator: ORGANIZATION,
      publisher: ORGANIZATION,
      dateModified: featureChecked,
      measurementTechnique:
        'Each feature is recorded from the provider public documentation and pricing pages, with a source link and the date it was checked.',
      license: LICENSE_URL,
      isAccessibleForFree: true,
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

export function comparePairStructuredData({
  title,
  description,
  pageUrl,
  pairTitle,
  faqs,
  providers,
  runDate,
}: {
  title: string;
  description: string;
  pageUrl: string;
  pairTitle: string;
  faqs: { question: string; answer: string }[];
  providers: { name: string; url: string; price: number | null }[];
  runDate: string | null;
}) {
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'WebPage',
      name: title,
      description,
      url: pageUrl,
      isPartOf: { '@type': 'WebSite', name: 'Cloud Browser Benchmark', url: `${SITE_URL}/` },
      publisher: ORGANIZATION,
      breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${pageUrl}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'Compare', item: `${SITE_URL}/compare/` },
        { '@type': 'ListItem', position: 3, name: pairTitle, item: pageUrl },
      ],
    },
    {
      '@type': 'FAQPage',
      mainEntity: faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: { '@type': 'Answer', text: faq.answer },
      })),
    },
    ORGANIZATION,
    ...providers.map((provider) => ({
      '@type': 'SoftwareApplication',
      name: provider.name,
      applicationCategory: 'DeveloperApplication',
      url: provider.url,
      ...(provider.price == null
        ? {}
        : {
            offers: {
              '@type': 'Offer',
              price: provider.price,
              priceCurrency: 'USD',
            },
          }),
    })),
  ];
  if (runDate) {
    graph.push({
      '@type': 'Dataset',
      name: `${pairTitle} benchmark results`,
      description: `Published head-to-head measurements for ${pairTitle}: protected-site bypass rate, median full round trip, infrastructure failure rate and list price per browser hour.`,
      url: pageUrl,
      creator: ORGANIZATION,
      publisher: ORGANIZATION,
      datePublished: runDate,
      measurementTechnique:
        'The same browser suite runs against both providers from one origin, on baseline and antibot-protected sites, at 1 session and at 5 concurrent sessions.',
      variableMeasured: [
        'Protected-site bypass rate',
        'Median full round trip',
        'Infrastructure failure rate',
        'List price per browser hour',
      ],
      license: LICENSE_URL,
      isAccessibleForFree: true,
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}
