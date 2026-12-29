import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { PageMenu, type PageMenuItem } from '@/components/PageMenu';
import { CopyPageMarkdownButton } from '@/components/Sections';
import {
  formatValue,
  latestRunDate,
  loadOtherBenchmarks,
  logoFor,
  shortName,
  sortRows,
  type OtherBenchmark,
} from '@/lib/other-benchmarks';
import { pageSocial } from '@/lib/metadata';
import {
  buildOtherBenchmarksMarkdown,
  listingMarkdownPath,
  OTHER_BENCHMARKS_MARKDOWN_PATH,
} from '@/lib/other-benchmarks-markdown';
import { SITE_URL } from '@/lib/site';

const PATH = '/other-benchmarks/';

const TITLE = 'Other Browser Benchmarks: Outside Results and Browserless Reruns';
const DESCRIPTION = 'Browser benchmarks that other groups publish, with their results, sources and caveats.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  ...pageSocial({ title: TITLE, description: DESCRIPTION, path: PATH }),
};

/** Outside benchmarks, rerun with Browserless where possible, rendered from committed result files. */
export default function OtherBenchmarksPage() {
  const benchmarks = loadOtherBenchmarks();
  const menu: PageMenuItem[] = benchmarks.map((b) => ({ id: b.slug, label: shortName(b) }));
  const markdown = buildOtherBenchmarksMarkdown(benchmarks);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData(benchmarks)).replace(/</g, '\\u003c') }}
      />

      <header className="pt-12 pb-8 sm:pt-16">
        <nav aria-label="Breadcrumb" className="text-sm text-ink-3">
          <a href="/" className="hover:text-ink">
            Home
          </a>
          <span aria-hidden className="mx-2">
            /
          </span>
          <span aria-current="page">Other benchmarks</span>
        </nav>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl text-ink sm:text-4xl">Other browser benchmarks</h1>
            <p className="mt-3 max-w-3xl text-base leading-relaxed text-ink-2">
              Browser benchmarks that other groups publish, with their results and caveats.
            </p>
          </div>
          <CopyPageMarkdownButton
            markdown={markdown}
            markdownHref={OTHER_BENCHMARKS_MARKDOWN_PATH}
            extraItems={benchmarks.map((b) => ({
              label: `${shortName(b)} markdown`,
              href: listingMarkdownPath(b.slug),
            }))}
          />
        </div>

        {benchmarks.length > 0 && (
          <div className="mt-6 grid auto-rows-fr gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {benchmarks.map((b) => (
              <a
                key={b.slug}
                href={`#${b.slug}`}
                className="flex h-full flex-col rounded-lg border border-line bg-surface px-4 py-3 hover:border-line-strong"
              >
                <span className="block font-medium text-ink">{shortName(b)}</span>
                <span className="mt-1 block text-sm text-ink-2">{b.summary}</span>
              </a>
            ))}
          </div>
        )}
      </header>

      <PageMenu items={menu} />

      {benchmarks.length === 0 ? (
        <p className="mt-10 text-sm text-ink-3">No outside benchmarks published yet.</p>
      ) : (
        <div className="mt-10 space-y-12">
          {benchmarks.map((b) => (
            <BenchmarkSection key={b.slug} bench={b} />
          ))}
        </div>
      )}
    </main>
  );
}

function BenchmarkSection({ bench }: { bench: OtherBenchmark }) {
  const rows = sortRows(bench);
  const titleId = `${bench.slug}-title`;
  return (
    <section id={bench.slug} aria-labelledby={titleId} className="scroll-mt-16 rounded-xl border border-line">
      <header className="border-b border-line px-5 py-5 sm:px-6">
        <h2 id={titleId} className="font-display text-2xl text-ink">
          {bench.name} results
        </h2>
        <p className="mt-2 text-sm text-ink-2">{bench.summary}</p>
        {bench.caveats.length > 0 && <CaveatCallout slug={bench.slug} items={bench.caveats} />}
      </header>

      <div className="space-y-8 px-5 py-6 sm:px-6">
        <Block id={`${bench.slug}-results`} title="Results">
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full min-w-[640px] text-left text-sm">
              <caption className="sr-only">{bench.name} results, sorted by the benchmark&apos;s own metric</caption>
              <thead className="border-b border-line text-ink-3">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Provider
                  </th>
                  {bench.columns.map((c) => (
                    <th key={c.key} scope="col" className="px-4 py-3 font-medium">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.label}-${row.measured_by}`} className="border-b border-line last:border-0">
                    <th scope="row" className="px-4 py-3 font-normal text-ink">
                      <ProviderCell label={row.label} />
                    </th>
                    {bench.columns.map((c) => (
                      <td key={c.key} className="num px-4 py-3">
                        {formatValue(row.values[c.key], c.format)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Block>

        <Block id={`${bench.slug}-sources`} title="Sources">
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {bench.rerun_url && (
              <li>
                <a className="text-ink-2 underline" href={bench.rerun_url} target="_blank" rel="noopener noreferrer">
                  {bench.name} Results ↗
                </a>
              </li>
            )}
            <li>
              <a className="text-ink-2 underline" href={bench.published_url} target="_blank" rel="noopener noreferrer">
                {bench.publisher}&apos;s published results ↗
              </a>
            </li>
            {bench.harness_url && (
              <li>
                <a className="text-ink-2 underline" href={bench.harness_url} target="_blank" rel="noopener noreferrer">
                  Original harness{bench.harness_commit ? ` @ ${bench.harness_commit.slice(0, 7)}` : ''} ↗
                </a>
              </li>
            )}
            {bench.data_url && (
              <li>
                <a className="text-ink-2 underline" href={bench.data_url} target="_blank" rel="noopener noreferrer">
                  {bench.publisher}&apos;s raw data ↗
                </a>
              </li>
            )}
          </ul>
        </Block>
      </div>
    </section>
  );
}

/** Row label with the provider's logo; rows without one keep the same indent. */
function ProviderCell({ label }: { label: string }) {
  const logo = logoFor(label);
  return (
    <span className="inline-flex items-center gap-2">
      {logo ? (
        <img
          src={`/logos/${logo}.png`}
          alt={`${label} logo`}
          width={16}
          height={16}
          loading="lazy"
          className="logo-mono h-4 w-4 shrink-0 rounded-[3px]"
        />
      ) : (
        <span aria-hidden className="h-4 w-4 shrink-0" />
      )}
      {label}
    </span>
  );
}

function CaveatCallout({ slug, items }: { slug: string; items: string[] }) {
  const headingId = `${slug}-caveats-heading`;
  return (
    <aside
      id={`${slug}-caveats`}
      role="note"
      aria-labelledby={headingId}
      className="mt-4 scroll-mt-16 rounded-lg border border-danger-border bg-danger-bg px-4 py-3 text-danger-fg"
    >
      <p id={headingId} className="flex items-center gap-2 text-sm font-medium">
        <TriangleAlert aria-hidden className="h-4 w-4 shrink-0" />
        Caveats
      </p>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </aside>
  );
}

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-16">
      <h3 className="mb-2 text-sm font-medium text-ink">{title}</h3>
      {children}
    </div>
  );
}

function structuredData(benchmarks: OtherBenchmark[]) {
  const pageUrl = `${SITE_URL}${PATH}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
          { '@type': 'ListItem', position: 2, name: 'Other benchmarks', item: pageUrl },
        ],
      },
      ...benchmarks.map((b) => {
        const rerun = b.rows.some((row) => row.measured_by === 'Browserless rerun');
        return {
          '@type': 'Dataset',
          name: rerun ? `${b.name} results rerun with Browserless` : `${b.name} results`,
          description: rerun
            ? `${b.measures} Includes ${b.publisher}'s published results and a Browserless rerun.`
            : `${b.measures} ${b.publisher}'s published results; Browserless was not rerun.`,
          url: `${pageUrl}#${b.slug}`,
          creator: rerun
            ? { '@type': 'Organization', name: 'Browserless', url: 'https://www.browserless.io' }
            : { '@type': 'Organization', name: b.publisher },
          isBasedOn: [b.published_url, b.harness_url, b.data_url].filter((u): u is string => !!u),
          temporalCoverage: latestRunDate(b),
          dateModified: latestRunDate(b),
          variableMeasured: b.columns.map((c) => c.label),
          keywords: [b.name, b.publisher, 'browser benchmark', 'Browserless'],
        };
      }),
    ],
  };
}
