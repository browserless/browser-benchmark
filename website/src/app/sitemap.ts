import type { MetadataRoute } from 'next';
import { buildSummary } from '@/lib/aggregate';
import { allPairs, isIndexedPair, pairRuns, pairSlug } from '@/lib/compare';
import { loadPricing, loadTrack1Releases } from '@/lib/loader';
import { providerPageRuns, providersAcrossRuns } from '@/lib/provider-profile';
import { latestRunDate, loadOtherBenchmarks } from '@/lib/other-benchmarks';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-static';

/** Newest outside-benchmark run, so the Other benchmarks page reports a real last-modified date. */
function otherBenchmarksModified(): Date | undefined {
  const dates = loadOtherBenchmarks().map(latestRunDate).sort();
  return dates.length ? new Date(`${dates.at(-1)}T00:00:00Z`) : undefined;
}

export default function sitemap(): MetadataRoute.Sitemap {
  const runs = loadTrack1Releases();
  if (runs.length === 0) {
    return [
      { url: `${SITE_URL}/`, changeFrequency: 'monthly', priority: 1 },
      { url: `${SITE_URL}/about/`, changeFrequency: 'monthly', priority: 0.6 },
      {
        url: `${SITE_URL}/other-benchmarks/`,
        lastModified: otherBenchmarksModified(),
        changeFrequency: 'monthly',
        priority: 0.7,
      },
    ];
  }
  const summary = buildSummary(runs, loadPricing());
  const lastModified = new Date(summary.meta.timestamp);
  return [
    { url: `${SITE_URL}/`, lastModified, changeFrequency: 'monthly', priority: 1 },
    { url: `${SITE_URL}/about/`, lastModified, changeFrequency: 'monthly', priority: 0.6 },
    {
      url: `${SITE_URL}/other-benchmarks/`,
      lastModified: otherBenchmarksModified(),
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    ...providersAcrossRuns(runs).map((provider) => ({
      url: `${SITE_URL}/providers/${provider}/`,
      lastModified: new Date(providerPageRuns(runs, provider)[0].meta.timestamp),
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
    { url: `${SITE_URL}/compare/`, lastModified, changeFrequency: 'monthly', priority: 0.8 },
    // Only first-wave pairs measured in the same run; the rest are built but kept out of the index for now.
    ...allPairs(providersAcrossRuns(runs))
      .filter(([a, b]) => isIndexedPair(a, b) && pairRuns(runs, a, b).length > 0)
      .map(([a, b]) => ({
        url: `${SITE_URL}/compare/${pairSlug(a, b)}/`,
        lastModified: new Date(pairRuns(runs, a, b)[0].meta.timestamp),
        changeFrequency: 'monthly' as const,
        priority: 0.7,
      })),
  ];
}
