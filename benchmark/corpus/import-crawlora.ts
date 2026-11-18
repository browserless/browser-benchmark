import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import { z } from 'zod';
import { canonicalizeUrl, registrableDomain } from './canonical-url.js';
import { atomicWrite, canonicalJson, readEntries, writeEntries } from './io.js';
import { CORPUS_SCHEMA_VERSION, corpusEntrySchema, type CorpusEntry } from './schema.js';
import { categoryForSourceAliases, categoryMap, loadTaxonomy, loadTaxonomySync, type Taxonomy } from './taxonomy.js';

const crawloraRowSchema = z.object({
  domain: z.string().min(1),
  rank: z.number().int().positive(),
  reachable: z.boolean(),
  protected: z.boolean(),
  final_url: z.string(),
  status: z.number().int().nonnegative(),
  vendors: z.array(z.string()).optional(),
  kinds: z.array(z.string()).optional(),
  difficulty_band: z.enum(['easy', 'medium', 'hard', 'blocked']).optional(),
  block_reason: z.string().optional(),
  enforcement: z.string().optional(),
  probed_at: z.iso.datetime().optional(),
});
type CrawloraRow = z.infer<typeof crawloraRowSchema>;

const SOURCE_ID = 'crawlora-top1m-20260614';
const IMPORT_SEED = 'browser-benchmark-stealth-corpus-v2';
const EXCLUDED_DOMAIN_PATTERNS = [
  /porn/i,
  /xxx/i,
  /hentai/i,
  /(?:^|[.-])sex(?:[.-]|$)/i,
  /sex(?:cam|hub|video)/i,
  /casino/i,
  /betting/i,
  /gambl/i,
  /poker/i,
  /(?:^|\.)bet$/i,
  /torrent/i,
];

interface Rejection {
  schemaVersion: 1;
  sourceId: string;
  sourceRecordId: string;
  rejectedAt: string;
  reasonCode: string;
  detail: string | null;
}

export function classifyCrawloraRow(row: CrawloraRow, taxonomy: Taxonomy = loadTaxonomySync()): string | null {
  return categoryForSourceAliases(taxonomy, row.vendors ?? []);
}

export function isAllowedCandidateUrl(value: string): boolean {
  try {
    const canonical = canonicalizeUrl(value);
    const domain = new URL(canonical).hostname.toLowerCase();
    return !EXCLUDED_DOMAIN_PATTERNS.some((pattern) => pattern.test(domain));
  } catch {
    return false;
  }
}

function sourceId(domain: string): string {
  return `crawlora-${createHash('sha256').update(domain).digest('hex').slice(0, 16)}`;
}

function stableOrder(domain: string): string {
  return createHash('sha256').update(`${IMPORT_SEED}:${domain}`).digest('hex');
}

function sourceMechanisms(row: CrawloraRow, fallback: CorpusEntry['mechanisms']): CorpusEntry['mechanisms'] {
  const mapped = new Set<CorpusEntry['mechanisms'][number]>();
  for (const kindName of row.kinds ?? []) {
    const kind = kindName.replaceAll('_', '-');
    if (kind === 'waf' || kind === 'captcha' || kind === 'access-control' || kind === 'rate-limit') mapped.add(kind);
    if (kind === 'bot-management') mapped.add('bot-management');
  }
  if (mapped.size === 0) for (const mechanism of fallback) mapped.add(mechanism);
  return [...mapped].sort();
}

export function crawloraEntry(
  row: CrawloraRow,
  category: string,
  taxonomy: Taxonomy = loadTaxonomySync(),
): CorpusEntry {
  const url = canonicalizeUrl(row.final_url);
  const observedAt = row.probed_at ?? '2026-06-14T00:00:00.000Z';
  const categoryConfig = categoryMap(taxonomy).get(category);
  if (!categoryConfig) throw new Error(`Unknown corpus category: ${category}`);
  return corpusEntrySchema.parse({
    schemaVersion: CORPUS_SCHEMA_VERSION,
    id: sourceId(registrableDomain(url)),
    url,
    domain: registrableDomain(url),
    category,
    mechanisms: sourceMechanisms(row, categoryConfig.defaultMechanisms),
    pageType: 'homepage',
    industry: null,
    assertion: null,
    classificationConfidence: 'source-reported',
    classificationEvidence: [
      {
        type: 'source-report',
        value: (row.vendors ?? []).join('|') || category,
        sourceId: SOURCE_ID,
        observedAt,
      },
    ],
    provenance: [{ sourceId: SOURCE_ID, sourceRecordId: row.domain.toLowerCase(), firstSeenAt: observedAt }],
    note: 'Imported as a candidate; requires a stable assertion and independent validation before eligibility.',
  });
}

export interface ImportResult {
  entries: CorpusEntry[];
  rejections: Rejection[];
}

export async function importCrawloraWithLedger(
  path: string,
  current: CorpusEntry[],
  taxonomy: Taxonomy = loadTaxonomySync(),
  knownRejections: Rejection[] = [],
): Promise<ImportResult> {
  const candidates = new Map<string, CrawloraRow[]>();
  const usedDomains = new Set(current.map(({ domain }) => domain));
  const rejectedRecords = new Set(knownRejections.map(({ sourceRecordId }) => sourceRecordId));
  const rejections = [...knownRejections];
  const input = createReadStream(path).pipe(createGunzip());
  const lines = createInterface({ input, crlfDelay: Infinity });
  let lineNumber = 0;
  for await (const line of lines) {
    lineNumber += 1;
    let row: CrawloraRow;
    try {
      row = crawloraRowSchema.parse(JSON.parse(line));
    } catch (error) {
      throw new Error(`Invalid Crawlora row at ${path}:${lineNumber}: ${String(error)}`, { cause: error });
    }
    const recordId = row.domain.toLowerCase();
    let finalDomain: string | null = null;
    try {
      finalDomain = registrableDomain(row.final_url);
    } catch {
      // Preserve the raw source identifier so the existing rejection path records the invalid URL.
    }
    if (rejectedRecords.has(recordId) || (finalDomain !== null && usedDomains.has(finalDomain))) continue;
    const category = classifyCrawloraRow(row, taxonomy);
    // Rows outside the configured taxonomy were never candidates and do not belong in the rejection ledger.
    if (!category) continue;
    let reasonCode: string | null = null;
    if (!row.reachable) reasonCode = 'source-unreachable';
    else if (!row.protected) reasonCode = 'source-unprotected';
    else if (!isAllowedCandidateUrl(row.final_url)) reasonCode = 'unsafe-or-invalid-url';
    if (!reasonCode && category) {
      try {
        const entry = crawloraEntry(row, category, taxonomy);
        if (entry.domain !== recordId) reasonCode = 'domain-mismatch';
      } catch {
        reasonCode = 'invalid-url';
      }
    }
    if (reasonCode) {
      rejectedRecords.add(recordId);
      rejections.push({
        schemaVersion: 1,
        sourceId: SOURCE_ID,
        sourceRecordId: recordId,
        rejectedAt: row.probed_at ?? '2026-06-14T00:00:00.000Z',
        reasonCode,
        detail: null,
      });
      continue;
    }
    const rows = candidates.get(category!) ?? [];
    rows.push(row);
    candidates.set(category!, rows);
  }

  const output = [...current];
  for (const category of taxonomy.categories) {
    const needed = Math.max(
      0,
      category.candidateBuffer - output.filter((entry) => entry.category === category.id).length,
    );
    const rows = (candidates.get(category.id) ?? []).sort((a, b) =>
      stableOrder(a.domain).localeCompare(stableOrder(b.domain)),
    );
    let added = 0;
    for (const row of rows) {
      if (added === needed) break;
      const entry = crawloraEntry(row, category.id, taxonomy);
      if (usedDomains.has(entry.domain)) continue;
      usedDomains.add(entry.domain);
      output.push(entry);
      added += 1;
    }
  }
  return { entries: output, rejections };
}

export async function importCrawlora(path: string, current: CorpusEntry[]): Promise<CorpusEntry[]> {
  return (await importCrawloraWithLedger(path, current)).entries;
}

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function main(): Promise<void> {
  const args = parseArgs({
    options: {
      crawlora: { type: 'string' },
      entries: { type: 'string', default: 'benchmark/corpus/data/entries.ndjson' },
      rejected: { type: 'string', default: 'benchmark/corpus/rejected.ndjson' },
      taxonomy: { type: 'string', default: 'benchmark/corpus/taxonomy.json' },
      sources: { type: 'string', default: 'benchmark/corpus/sources.json' },
      'reset-rejections': { type: 'boolean', default: false },
    },
  });
  if (!args.values.crawlora) throw new Error('--crawlora must point to Crawlora top1m.jsonl.gz');
  const [current, taxonomy, sources] = await Promise.all([
    readEntries(args.values.entries!),
    loadTaxonomy(args.values.taxonomy!),
    readFile(args.values.sources!, 'utf8').then(
      (value) => JSON.parse(value) as { sources: { id: string; sha256?: string }[] },
    ),
  ]);
  const expectedHash = sources.sources.find(({ id }) => id === SOURCE_ID)?.sha256;
  if (!expectedHash) throw new Error(`${SOURCE_ID} has no sha256 in ${args.values.sources}`);
  const actualHash = await sha256(args.values.crawlora);
  if (actualHash !== expectedHash)
    throw new Error(`source checksum mismatch: expected ${expectedHash}, got ${actualHash}`);
  let knownRejections: Rejection[] = [];
  if (!args.values['reset-rejections']) {
    try {
      knownRejections = (await readFile(args.values.rejected!, 'utf8'))
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Rejection);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  const result = await importCrawloraWithLedger(args.values.crawlora, current, taxonomy, knownRejections);
  await writeEntries(args.values.entries!, result.entries);
  await atomicWrite(
    args.values.rejected!,
    `${result.rejections
      .sort((a, b) => a.sourceRecordId.localeCompare(b.sourceRecordId))
      .map((row) => canonicalJson(row))
      .join('\n')}\n`,
  );
  console.log(
    JSON.stringify({ before: current.length, after: result.entries.length, rejected: result.rejections.length }),
  );
}

if (process.argv[1] && basename(fileURLToPath(import.meta.url)) === basename(process.argv[1])) await main();
