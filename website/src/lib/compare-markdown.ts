import { findCell, type Concurrency, type Summary, type TargetSet } from './aggregate';
import type { PairFaqItem, PairMetric, PairTldrItem } from './compare-copy';
import { MATRIX_GUIDE_HEADING, type PairPickSection } from './compare-page-copy';
import { featureCell, featureStatusLabel, providerProducts, type FeaturesFile } from './features';
import { fmtDate, providerName } from './format';
import { compareHeadToHead, HEAD_TO_HEAD_ROWS } from './head-to-head';

/**
 * Markdown export of the compare pages for "Copy page" and the Open-in-LLM actions. Mirrors each page section
 * by section with the same qualifier vocabulary as the site: -- not measured, * provisional, † not benchmarked,
 * est. estimated cost. Generated from the same data the page renders, never hand-written.
 */

const QUALIFIERS = 'Qualifiers: -- not measured, * provisional sample, † not benchmarked, est. estimated cost.';

/** Escapes backslashes before pipes, so text ending in a backslash cannot break out of its table cell. */
function cell(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

function table(header: string[], rows: string[][]): string {
  return [
    `| ${header.map(cell).join(' | ')} |`,
    `| ${header.map((h) => '-'.repeat(Math.max(3, h.length))).join(' | ')} |`,
    ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
  ].join('\n');
}

/**
 * One table per feature area. A feature with sub-features is listed as its sub-features only, as on the page.
 * A missing entry reads Unknown. With `notes`, each table is followed by every entry's detail, source and checked
 * date, so a plan-gated or partial "Yes" keeps its limits; the nine-provider index leaves them out for length.
 */
export function featureTablesMarkdown(
  data: FeaturesFile,
  providers: string[],
  { notes = false }: { notes?: boolean } = {},
): string {
  return data.areas
    .map((area) => {
      const rows = area.features.flatMap((feature) =>
        feature.children?.length
          ? feature.children.map((child) => ({ id: child.id, label: `${feature.label}: ${child.label}` }))
          : [{ id: feature.id, label: feature.label }],
      );
      const body = table(
        ['Feature', ...providers.map(providerName)],
        rows.map((row) => [
          row.label,
          ...providers.map((provider) => featureStatusLabel(featureCell(data, provider, row.id).status)),
        ]),
      );
      const evidence = notes
        ? rows.flatMap((row) =>
            providers.flatMap((provider) => {
              const cell = featureCell(data, provider, row.id);
              if (cell.status === 'unknown' || (!cell.detail && !cell.source)) return [];
              const source = cell.source
                ? ` Source: ${cell.source}${cell.checked ? `, checked ${cell.checked}` : ''}.`
                : '';
              const detail = cell.detail
                ? ` ${cell.detail
                    .replace(/\s+/g, ' ')
                    .trim()
                    .replace(/([^.!?])$/, '$1.')}`
                : '';
              return [
                `- ${row.label}, ${providerName(provider)}: ${featureStatusLabel(cell.status)}.${detail}${source}`,
              ];
            }),
          )
        : [];
      return [`### ${area.label}`, body, ...(evidence.length ? [`Notes:\n\n${evidence.join('\n')}`] : [])].join('\n\n');
    })
    .join('\n\n');
}

function scopeTable(summary: Summary, a: string, b: string, targetSet: TargetSet, concurrency: Concurrency): string {
  const cellA = findCell(summary.cells, a, targetSet, concurrency, null);
  const cellB = findCell(summary.cells, b, targetSet, concurrency, null);
  const rows = HEAD_TO_HEAD_ROWS.map((row) => {
    const result = compareHeadToHead(cellA, cellB, row);
    const mark = (side: 'a' | 'b') => (result.better === side ? ' (better)' : '');
    return [
      `${row.label}${row.unit ? ` (${row.unit})` : ''}`,
      `${result.a.text}${mark('a')}`,
      `${result.b.text}${mark('b')}`,
      result.diff,
    ];
  });
  const sessions = (cell: typeof cellA) =>
    cell?.status === 'benchmarked'
      ? `${cell.completionRate.n} across ${cell.completionRate.targetCount} targets`
      : '--';
  rows.push(['Sessions measured', sessions(cellA), sessions(cellB), '']);
  const scope = `${targetSet === 'protected' ? 'Antibot-protected sites' : 'Baseline sites'}, ${concurrency} ${
    concurrency === 1 ? 'session' : 'concurrent sessions'
  }`;
  return `### ${scope}\n\n${table(['Metric', providerName(a), providerName(b), 'Difference'], rows)}`;
}

/** As on the page: a provisional headline value carries `*`; list price never does. */
function headlineValue(value: PairMetric['a']): string {
  return `${value.formatted}${value.provisional && value.value != null ? '*' : ''}`;
}

export interface PairPlanSummary {
  free: string;
  entry: string;
  concurrency: string;
}

export interface PairMarkdownInput {
  a: string;
  b: string;
  title: string;
  url: string;
  /** Null when no published run measured both providers. */
  summary: Summary | null;
  metrics: PairMetric[];
  intro: string | null;
  matrixGuide: string | null;
  historyCaption: string | null;
  featureCaption: string;
  stealthIntro: string;
  planLists: { a: string; b: string };
  pick: PairPickSection;
  faqs: PairFaqItem[];
  /** The summary box at the top of the page. */
  tldr: PairTldrItem[];
  features: FeaturesFile;
  planA: PairPlanSummary;
  planB: PairPlanSummary;
  pricingUpdated: string | null;
}

export function buildPairMarkdown(input: PairMarkdownInput): string {
  const { a, b, title, url, summary, metrics, faqs, tldr, features, planA, planB } = input;
  const nameA = providerName(a);
  const nameB = providerName(b);
  const parts: string[] = [
    `# ${title}: benchmark results, features and pricing`,
    `Source: ${url}\n\nBrowserless maintains this benchmark. Every provider runs through the same open-source harness, and no overall winner is declared: each metric marks the side that measured better.`,
  ];
  if (tldr.length) parts.push(`## TL;DR\n\n${tldr.map((item) => `- **${item.label}:** ${item.text}`).join('\n')}`);

  if (summary) {
    parts.push(
      `## How ${title} measured\n\n${input.intro ?? ''}\n\nFrom the run published ${fmtDate(summary.meta.timestamp)}. ${QUALIFIERS}`,
      table(
        ['Headline metric', nameA, nameB, 'Measured better'],
        metrics.map((metric) => [
          metric.label,
          headlineValue(metric.a),
          headlineValue(metric.b),
          metric.better === 'a' ? nameA : metric.better === 'b' ? nameB : '--',
        ]),
      ),
    );
    if (input.matrixGuide) parts.push(`### ${MATRIX_GUIDE_HEADING}\n\n${input.matrixGuide}`);
    parts.push(
      scopeTable(summary, a, b, 'baseline', 1),
      scopeTable(summary, a, b, 'protected', 1),
      scopeTable(summary, a, b, 'baseline', 5),
      scopeTable(summary, a, b, 'protected', 5),
    );
    if (input.historyCaption) parts.push(`### Run history\n\n${input.historyCaption}`);
  } else {
    parts.push(`## Benchmark\n\nNo published run has measured ${nameA} and ${nameB} together yet.`);
  }

  const lineup = [a, b]
    .map((provider) => {
      const products = providerProducts(features, provider);
      const body = products.length
        ? products.map((product) => `- **${product.name}:** ${product.description}`).join('\n')
        : 'Product lineup not added yet.';
      return `### ${providerName(provider)}\n\n${body}`;
    })
    .join('\n\n');
  parts.push(`## Products\n\n${lineup}`);

  parts.push(
    `## Features\n\n${input.featureCaption}`,
    `### What gets a session past bot detection\n\n${input.stealthIntro}`,
    featureTablesMarkdown(features, [a, b], { notes: true }),
  );

  parts.push(
    `## Plans and pricing\n\nFrom the benchmark pricing snapshot, last updated ${input.pricingUpdated ?? '--'}.`,
    table(
      ['Plan detail', nameA, nameB],
      [
        ['Plans', input.planLists.a, input.planLists.b],
        ['Free tier', planA.free, planB.free],
        ['Cheapest paid plan', planA.entry, planB.entry],
        ['Concurrency', planA.concurrency, planB.concurrency],
      ],
    ),
  );

  parts.push(
    `## Which should you pick?\n\n${input.pick.leads.join('\n\n')}\n\n${table(
      ['', nameA, nameB],
      input.pick.rows.map((row) => [row.label, row.a, row.b]),
    )}`,
  );
  if (faqs.length) {
    parts.push(
      `## FAQ\n\n${faqs
        .map((faq) => {
          const bullets = faq.bullets?.length ? `\n\n${faq.bullets.map((bullet) => `- ${bullet}`).join('\n')}` : '';
          return `**${faq.question}**\n\n${faq.lead ?? faq.answer}${bullets}`;
        })
        .join('\n\n')}`,
    );
  }

  return `${parts.join('\n\n')}\n`;
}

export function buildCompareIndexMarkdown(input: {
  url: string;
  siteUrl: string;
  providers: string[];
  pairs: { title: string; href: string }[];
  features: FeaturesFile;
}): string {
  const { url, siteUrl, providers, pairs, features } = input;
  return `${[
    '# Compare cloud browser providers',
    `Source: ${url}`,
    `## Comparisons\n\n${pairs.map((pair) => `- [${pair.title}](${siteUrl}${pair.href})`).join('\n')}`,
    `## Feature matrix\n\nFrom each provider's own public documentation. Unknown means no statement was found, not that the feature is missing. A Yes or Limited can carry limits, such as a paid plan, that this table does not show; each provider's details, sources and checked dates are on its page:\n\n${providers
      .map((provider) => `- [${providerName(provider)}](${siteUrl}/providers/${provider}/#features)`)
      .join('\n')}`,
    featureTablesMarkdown(features, providers),
  ].join('\n\n')}\n`;
}
