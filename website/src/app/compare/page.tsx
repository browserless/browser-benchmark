import type { Metadata } from 'next';
import { CopyMarkdownButton } from '@/components/CopyMarkdownButton';
import { FeatureTable } from '@/components/FeatureTable';
import { StickyFeatureTableWrapper } from '@/components/StickyFeatureHeader';
import { allPairs, compareHref, isIndexedPair, pairSlug, pairTitle } from '@/lib/compare';
import { buildCompareIndexMarkdown } from '@/lib/compare-markdown';
import { loadFeatures } from '@/lib/features';
import { SITE_URL } from '@/lib/site';
import { loadTrack1Releases } from '@/lib/loader';
import { providersAcrossRuns } from '@/lib/provider-profile';

export const metadata: Metadata = {
  title: 'Compare Cloud Browser Providers: Benchmark and Features | Browser Benchmark',
  description:
    'Head-to-head comparisons of cloud browser providers on protected-site bypass, speed, reliability and price, plus a feature matrix across every provider.',
  alternates: { canonical: '/compare/' },
};

export default function ComparePage() {
  const providers = providersAcrossRuns(loadTrack1Releases());
  const pairs = allPairs(providers);
  const popular = pairs.filter(([a, b]) => isIndexedPair(a, b));
  const others = pairs.filter(([a, b]) => !isIndexedPair(a, b));
  const features = loadFeatures();
  const markdown = buildCompareIndexMarkdown({
    url: `${SITE_URL}/compare/`,
    siteUrl: SITE_URL,
    providers,
    pairs: pairs.map(([a, b]) => ({ title: pairTitle(a, b), href: compareHref(a, b) })),
    features,
  });

  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <header className="pt-12 pb-8 sm:pt-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium tracking-widest text-[var(--accent)] uppercase">Compare</p>
            <h1 className="mt-1 font-display text-3xl text-ink sm:text-4xl">Compare cloud browser providers</h1>
          </div>
          <CopyMarkdownButton
            markdown={markdown}
            llmIntro="Here is the provider comparison index of the Cloud Browser Benchmark (an open comparison of browser automation tools), with its feature matrix. Help me interpret it, and treat Unknown feature entries as not documented rather than missing."
          />
        </div>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-ink-2">
          Pick two providers to see their benchmark results side by side, then their products, features and plans.
          Browserless maintains this benchmark; every provider runs through the same open-source harness.
        </p>
      </header>

      <section>
        <h2 className="font-display text-2xl text-ink">Popular comparisons</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {popular.map(([a, b]) => (
            <li key={pairSlug(a, b)}>
              <a
                href={compareHref(a, b)}
                className="flex items-center gap-2 rounded-lg border border-line bg-surface p-4 font-medium text-ink hover:border-accent/40"
              >
                {[a, b].map((provider) => (
                  <img
                    key={provider}
                    src={`/logos/${provider}.png`}
                    alt=""
                    width={18}
                    height={18}
                    className="logo-mono h-4.5 w-4.5 rounded-[3px]"
                  />
                ))}
                {pairTitle(a, b)}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section id="matrix" className="scroll-mt-28 pt-12">
        {/* Ten provider columns need more than the text column, so the whole section breaks out: centred under
            the column and capped at 90rem, with the heading aligned to the table it labels. */}
        <div className="relative left-1/2 -ml-[50vw] w-screen">
          <div className="mx-auto max-w-[90rem] px-3 sm:px-4 lg:px-6">
            <h2 className="font-display text-2xl text-ink">Feature matrix</h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
              Every provider&apos;s features, from its own docs and pricing pages. Each entry links to its source.
            </p>
            <div className="mt-5">
              <StickyFeatureTableWrapper providers={providers}>
                <FeatureTable data={features} providers={providers} />
              </StickyFeatureTableWrapper>
            </div>
          </div>
        </div>
      </section>

      {others.length > 0 ? (
        <section className="pt-12">
          <h2 className="font-display text-2xl text-ink">All comparisons</h2>
          <ul className="mt-4 columns-1 gap-6 text-sm sm:columns-2 lg:columns-3">
            {others.map(([a, b]) => (
              <li key={pairSlug(a, b)} className="py-1">
                <a href={compareHref(a, b)} className="text-[var(--accent)] hover:underline">
                  {pairTitle(a, b)}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
