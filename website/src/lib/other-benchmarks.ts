import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Benchmarks other groups publish, rerun with Browserless where possible. Each benchmark is one
 * committed JSON file in official_results/other-benchmarks/; values are never
 * hardcoded in pages. Build-only: never import into client code.
 */
export const OTHER_BENCHMARKS_DIR = path.resolve('official_results/other-benchmarks');

const valueSchema = z.union([z.number(), z.string(), z.null()]);

const columnSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  format: z.enum(['percent', 'integer', 'decimal', 'text']),
});

export const otherBenchmarkSchema = z
  .object({
    schema_version: z.literal(1),
    slug: z.string().regex(/^[a-z0-9-]+$/),
    /** Position on the page, ascending. */
    display_order: z.number().int().nonnegative(),
    name: z.string().min(1),
    /** Shorter name for titles, menus and cards; defaults to `name`. */
    short_name: z.string().min(1).optional(),
    publisher: z.string().min(1),
    published_url: z.string().url(),
    /** Null when the publisher has not released its harness. */
    harness_url: z.string().url().nullable(),
    harness_commit: z
      .string()
      .regex(/^[0-9a-f]{40}$/)
      .nullable(),
    /** The publisher's raw result data, when it is published apart from a harness. */
    data_url: z.string().url().optional(),
    /** Null when Browserless could not rerun the benchmark; only the publisher's results are shown. */
    rerun_url: z.string().url().nullable(),
    /** One sentence on what the benchmark measures, shown in cards and section headers. */
    summary: z.string().min(1).max(160),
    measures: z.string().min(1),
    method: z.array(z.string().min(1)).min(1),
    runs: z
      .array(
        z.object({
          label: z.string().min(1),
          date: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/),
          region: z.string().nullable(),
          detail: z.string().min(1),
        }),
      )
      .min(1),
    columns: z.array(columnSchema).min(1),
    sort: z.array(z.object({ key: z.string(), direction: z.enum(['asc', 'desc']) })).min(1),
    rows: z
      .array(
        z.object({
          label: z.string().min(1),
          measured_by: z.string().min(1),
          values: z.record(z.string(), valueSchema),
        }),
      )
      .min(1),
    caveats: z.array(z.string().min(1)),
  })
  .superRefine((bench, ctx) => {
    const keys = new Set(bench.columns.map((c) => c.key));
    for (const s of bench.sort) {
      if (!keys.has(s.key)) ctx.addIssue({ code: 'custom', message: `sort key "${s.key}" is not a column` });
    }
    bench.rows.forEach((row, i) => {
      for (const key of keys) {
        if (!(key in row.values)) ctx.addIssue({ code: 'custom', message: `row ${i} is missing "${key}"` });
      }
      for (const column of bench.columns) {
        const v = row.values[column.key];
        const numeric = column.format !== 'text';
        if (v !== null && v !== undefined && numeric !== (typeof v === 'number')) {
          ctx.addIssue({ code: 'custom', message: `row ${i} "${column.key}" has the wrong type` });
        }
        if (column.format === 'percent' && typeof v === 'number' && (v < 0 || v > 1)) {
          ctx.addIssue({ code: 'custom', message: `row ${i} "${column.key}" must be a fraction between 0 and 1` });
        }
      }
    });
  });

export type OtherBenchmark = z.infer<typeof otherBenchmarkSchema>;
export type OtherBenchmarkRow = OtherBenchmark['rows'][number];

/**
 * Rows ordered strictly by the benchmark's own sort keys, so no provider gets a
 * placement preference. Nulls sort last; ties keep file order.
 */
export function sortRows(bench: OtherBenchmark): OtherBenchmarkRow[] {
  return bench.rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      for (const { key, direction } of bench.sort) {
        const av = a.row.values[key];
        const bv = b.row.values[key];
        if (av === bv) continue;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        const diff = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
        if (diff !== 0) return direction === 'asc' ? diff : -diff;
      }
      return a.index - b.index;
    })
    .map(({ row }) => row);
}

export function formatValue(
  value: number | string | null | undefined,
  format: OtherBenchmark['columns'][number]['format'],
): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (format === 'percent') return `${(value * 100).toFixed(1)}%`;
  if (format === 'integer') return value.toFixed(0);
  return value.toFixed(value % 1 === 0 ? 0 : 1);
}

/** Every committed outside benchmark, validated, in `display_order` order. */
export function loadOtherBenchmarks(dir: string = OTHER_BENCHMARKS_DIR): OtherBenchmark[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const parsed = otherBenchmarkSchema.safeParse(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
      if (!parsed.success) throw new Error(`${f}: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
      if (`${parsed.data.slug}.json` !== f)
        throw new Error(`${f}: slug "${parsed.data.slug}" does not match the file name`);
      return parsed.data;
    })
    .sort((a, b) => a.display_order - b.display_order);
}

/** The latest run date on the benchmark, as an ISO day (month-only dates resolve to the 1st). */
export function latestRunDate(bench: OtherBenchmark): string {
  return bench.runs
    .map((r) => (r.date.length === 7 ? `${r.date}-01` : r.date))
    .sort()
    .at(-1)!;
}

/** Row-label prefixes (lower case) and the logo in public/logos/ each one uses. */
const LOGO_PREFIXES: [prefix: string, slug: string][] = [
  ['browserless', 'browserless'],
  ['anchor', 'anchorbrowser'],
  ['browser use', 'browserusecloud'],
  ['browserbase', 'browserbase'],
  ['hyperbrowser', 'hyperbrowser'],
  ['kernel', 'kernel'],
  ['steel', 'steel'],
  ['bright data', 'brightdata'],
  ['scrapfly', 'scrapfly'],
  ['scrapeless', 'scrapeless'],
  ['zenrows', 'zenrows'],
  ['apify', 'apify'],
  ['firecrawl', 'firecrawl'],
  ['string', 'string'],
  ['browser cash', 'browsercash'],
  ['zyte', 'zyte'],
  ['driver', 'driver'],
  ['boat', 'boat'],
  ['truecrawl', 'truecrawl'],
  ['botcloud', 'botcloud'],
  ['scrape.do', 'scrapedo'],
  ['notte', 'notte'],
  ['tinyfish', 'tinyfish'],
  ['skyvern', 'skyvern'],
  ['nstbrowser', 'nstbrowser'],
  ['parallel', 'parallel'],
  ['thordata', 'thordata'],
  ['rebrowser', 'rebrowser'],
  ['context.dev', 'contextdev'],
  ['gologin', 'gologin'],
  ['oxylabs', 'oxylabs'],
  ['scrapingbee', 'scrapingbee'],
  ['cloudflare', 'cloudflare'],
  ['geonode', 'geonode'],
];

/** The provider logo for a row, by its label; null when there is none. */
export function logoFor(label: string): string | null {
  const lower = label.toLowerCase();
  return LOGO_PREFIXES.find(([prefix]) => lower.startsWith(prefix))?.[1] ?? null;
}

/** Name for titles, menus and cards. */
export function shortName(bench: OtherBenchmark): string {
  return bench.short_name ?? bench.name;
}
