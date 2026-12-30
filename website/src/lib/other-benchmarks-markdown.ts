import { formatValue, shortName, sortRows, type OtherBenchmark } from './other-benchmarks';

/** Escape a markdown table cell so pipes and backslashes stay inside the cell. */
export function escapeMarkdownCell(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}

export const OTHER_BENCHMARKS_PAGE_PATH = '/other-benchmarks/';
export const OTHER_BENCHMARKS_MARKDOWN_PATH = '/other-benchmarks.md';

export function listingMarkdownPath(slug: string): string {
  return `/other-benchmarks/${slug}.md`;
}

function table(header: string[], rows: string[][]): string {
  const cells = (row: string[]) => `| ${row.map(escapeMarkdownCell).join(' | ')} |`;
  return [cells(header), `| ${header.map(() => '---').join(' | ')} |`, ...rows.map(cells)].join('\n');
}

function sourceLines(bench: OtherBenchmark): string[] {
  const lines: string[] = [];
  if (bench.rerun_url) lines.push(`- [${bench.name} results](${bench.rerun_url})`);
  lines.push(`- [${bench.publisher}'s published results](${bench.published_url})`);
  if (bench.harness_url) {
    const commit = bench.harness_commit ? ` @ ${bench.harness_commit.slice(0, 7)}` : '';
    lines.push(`- [Original harness${commit}](${bench.harness_url})`);
  }
  if (bench.data_url) lines.push(`- [${bench.publisher}'s raw data](${bench.data_url})`);
  return lines;
}

/** One listing, in the same order as the page: summary, measures, method, caveats, then results. */
export function buildListingMarkdown(bench: OtherBenchmark): string {
  const rows = sortRows(bench).map((row) => [
    row.label,
    ...bench.columns.map((column) => formatValue(row.values[column.key], column.format)),
  ]);
  const lines = [
    `# ${bench.name}`,
    '',
    bench.summary,
    '',
    '## What it measures',
    '',
    bench.measures,
    '',
    '## Method',
    '',
    ...bench.method.map((step) => `- ${step}`),
    '',
  ];
  if (bench.caveats.length > 0) {
    lines.push('## Caveats', '', ...bench.caveats.map((caveat) => `- ${caveat}`), '');
  }
  lines.push(
    '## Results',
    '',
    table(['Provider', ...bench.columns.map((column) => column.label)], rows),
    '',
    '## Source',
    '',
    ...sourceLines(bench),
    '',
    `[Markdown for this listing](${listingMarkdownPath(bench.slug)})`,
    '',
  );
  return lines.join('\n');
}

/** Full Other benchmarks page: intro, then each listing with a link to its own markdown file. */
export function buildOtherBenchmarksMarkdown(benchmarks: OtherBenchmark[]): string {
  const lines = [
    '# Other browser benchmarks',
    '',
    'Browser benchmarks that other groups publish, with their results and caveats.',
    '',
    `[Page markdown](${OTHER_BENCHMARKS_MARKDOWN_PATH})`,
    '',
  ];
  for (const bench of benchmarks) {
    lines.push(
      `## ${bench.name}`,
      '',
      `[${shortName(bench)} markdown](${listingMarkdownPath(bench.slug)})`,
      '',
      buildListingMarkdown(bench).replace(/^# .*\n\n/, ''),
    );
  }
  return lines.join('\n');
}

export function listingMarkdownDocuments(
  benchmarks: OtherBenchmark[],
): { slug: string; path: string; markdown: string }[] {
  return benchmarks.map((bench) => ({
    slug: bench.slug,
    path: listingMarkdownPath(bench.slug),
    markdown: buildListingMarkdown(bench),
  }));
}
