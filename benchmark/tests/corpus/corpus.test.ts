import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { renderCorpusArtifacts, type SourceManifest } from '../../corpus/build-corpus.js';
import { canonicalizeUrl, isPublicIp, registrableDomain } from '../../corpus/canonical-url.js';
import {
  assertCorpusInvariants,
  corpusCsv,
  materializeCorpus,
  readDecisions,
  readEntries,
  readValidationEvents,
  serializeEntries,
} from '../../corpus/io.js';
import {
  classifyCrawloraRow,
  importCrawlora,
  importCrawloraWithLedger,
  isAllowedCandidateUrl,
} from '../../corpus/import-crawlora.js';
import { loadTaxonomy } from '../../corpus/taxonomy.js';
import {
  CORPUS_SCHEMA_VERSION,
  DECISION_SCHEMA_VERSION,
  VALIDATION_SCHEMA_VERSION,
  type CorpusDecision,
  type CorpusEntry,
  type ValidationEvent,
} from '../../corpus/schema.js';

const entriesPath = 'benchmark/corpus/data/entries.ndjson';
const decisionsPath = 'benchmark/corpus/state/decisions.ndjson';
const eventsPath = 'benchmark/corpus/validation/events.ndjson';
const generatedCsvPath = 'benchmark/corpus/generated/stealth-urls.csv';
const generatedCorpusPath = 'benchmark/corpus/generated/stealth-urls.ndjson';
const generatedCoveragePath = 'benchmark/corpus/generated/coverage.json';
const generatedVersionPath = 'benchmark/corpus/generated/version.json';
const generatedReviewPath = 'benchmark/corpus/generated/review-queue.ndjson';

test('canonicalization removes fragments and tracking parameters while sorting meaningful query parameters', () => {
  assert.equal(
    canonicalizeUrl('https://EXAMPLE.com/path/?utm_source=x&b=2&a=1#section'),
    'https://example.com/path?a=1&b=2',
  );
  assert.equal(registrableDomain('https://shop.example.co.uk/page'), 'example.co.uk');
  assert.equal(isAllowedCandidateUrl('https://user:pass@example.com/'), false);
  assert.equal(isAllowedCandidateUrl('https://example-casino.com/'), false);
});

test('public IP checks reject private, reserved, documentation, and embedded address ranges', () => {
  for (const address of [
    '10.0.0.1',
    '100.64.0.1',
    '192.0.0.1',
    '192.0.2.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '::ffff:127.0.0.1',
    '64:ff9b::7f00:1',
    '2001:db8::1',
  ]) {
    assert.equal(isPublicIp(address), false, address);
  }
  assert.equal(isPublicIp('1.1.1.1'), true);
  assert.equal(isPublicIp('2606:4700:4700::1111'), true);
});

test('Crawlora import reports source path and physical line for malformed rows', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'corpus-import-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'source.gz');
  const current = await readEntries(entriesPath);
  const valid = {
    domain: 'example.com',
    rank: 1,
    reachable: true,
    protected: true,
    final_url: 'https://example.com/',
    status: 200,
    vendors: ['Cloudflare'],
  };
  await writeFile(path, gzipSync(`${JSON.stringify(valid)}\n{\n`));
  await assert.rejects(importCrawlora(path, current), (error: Error) => {
    assert.ok(error.message.includes(`${path}:2`), error.message);
    return true;
  });
});

test('Crawlora import deduplicates by the final URL registrable domain without rewriting source IDs', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'corpus-import-domain-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'source.gz');
  const current = await readEntries(entriesPath);
  const existing = current[0];
  const row = {
    domain: `www.${existing.domain}`,
    rank: 1,
    reachable: true,
    protected: true,
    final_url: existing.url,
    status: 200,
    vendors: ['Cloudflare'],
  };
  await writeFile(path, gzipSync(`${JSON.stringify(row)}\n`));
  const result = await importCrawloraWithLedger(path, current);
  assert.equal(result.entries.length, current.length);
  assert.deepEqual(result.rejections, []);
});

test('checked-in corpus is valid, deterministic, and all generated artifacts are current', async () => {
  const [entries, decisions, events, taxonomy, sources] = await Promise.all([
    readEntries(entriesPath),
    readDecisions(decisionsPath),
    readValidationEvents(eventsPath),
    loadTaxonomy(),
    readFile('benchmark/corpus/sources.json', 'utf8').then((value) => JSON.parse(value) as SourceManifest),
  ]);
  const materialized = assertCorpusInvariants(entries, decisions, events, taxonomy, { enforceCategoryMinimums: false });
  const rendered = renderCorpusArtifacts(entries, decisions, events, taxonomy, sources);
  assert.ok(entries.length >= 1_000);
  assert.equal(new Set(entries.map(({ url }) => url)).size, entries.length);
  assert.equal(serializeEntries(entries), serializeEntries([...entries].reverse()));
  assert.equal(rendered.csv, corpusCsv(materialized));
  for (const [path, expected] of [
    [generatedCorpusPath, rendered.materialized],
    [generatedCsvPath, rendered.csv],
    [generatedCoveragePath, rendered.coverage],
    [generatedVersionPath, rendered.version],
    [generatedReviewPath, rendered.review],
  ]) {
    assert.equal(await readFile(path, 'utf8'), expected, path);
  }
});

test('corpus version and generated artifacts do not depend on decision or validation order', async () => {
  const [entries, decisions, events, taxonomy, sources] = await Promise.all([
    readEntries(entriesPath),
    readDecisions(decisionsPath),
    readValidationEvents(eventsPath),
    loadTaxonomy(),
    readFile('benchmark/corpus/sources.json', 'utf8').then((value) => JSON.parse(value) as SourceManifest),
  ]);
  // The preflight holds these in the order its concurrent checks finished, while the files keep them sorted.
  assert.deepEqual(
    renderCorpusArtifacts(entries, [...decisions].reverse(), [...events].reverse(), taxonomy, sources),
    renderCorpusArtifacts(entries, decisions, events, taxonomy, sources),
  );

  // Two checks of one candidate can share a timestamp; the review queue must still pick the same one.
  const candidate = materializeCorpus(entries, decisions, events).find(({ status }) => status === 'candidate')!;
  const latest = events.filter(({ targetId }) => targetId === candidate.id).at(-1)!;
  const checkedAt = '2099-01-01T00:00:00.000Z';
  const tied: ValidationEvent[] = [
    { ...latest, id: 'validation-tie-a', result: { ...latest.result, checkedAt, observedCategories: [] } },
    {
      ...latest,
      id: 'validation-tie-b',
      result: { ...latest.result, checkedAt, observedCategories: [candidate.vendor] },
    },
  ];
  assert.equal(
    renderCorpusArtifacts(entries, decisions, [...events, ...tied], taxonomy, sources).review,
    renderCorpusArtifacts(entries, decisions, [...events, ...tied.reverse()], taxonomy, sources).review,
  );
});

test('materialized state preserves legacy targets and records explicit quarantine decisions', async () => {
  const [entries, decisions, events] = await Promise.all([
    readEntries(entriesPath),
    readDecisions(decisionsPath),
    readValidationEvents(eventsPath),
  ]);
  const materialized = materializeCorpus(entries, decisions, events);
  assert.equal(materialized.filter(({ sourceId }) => sourceId.startsWith('browser-benchmark-protected-v')).length, 39);
  assert.ok(
    materialized
      .filter(({ status }) => status === 'eligible')
      .every(({ containsText, lastValidationId }) => containsText && lastValidationId),
  );
  assert.ok(materialized.some(({ status }) => status === 'quarantined'));
});

test('eligibility may combine blocked category evidence with separate browser-content evidence', async () => {
  const [sourceEntry, taxonomy] = await Promise.all([
    readEntries(entriesPath).then(([entry]) => entry),
    loadTaxonomy(),
  ]);
  const entry: CorpusEntry = {
    ...sourceEntry,
    schemaVersion: CORPUS_SCHEMA_VERSION,
    assertion: { type: 'contains-text', value: 'Stable rendered page heading', source: 'heading' },
  };
  const categoryEvent: ValidationEvent = {
    schemaVersion: VALIDATION_SCHEMA_VERSION,
    id: 'validation-category-evidence',
    targetId: entry.id,
    validatorVersion: 'passive-test',
    result: {
      checkedAt: '2026-10-06T00:00:00.000Z',
      finalUrl: entry.url,
      redirectChain: [entry.url],
      httpStatus: 200,
      observedCategories: [entry.category],
      assertionPresent: null,
      authenticationDetected: false,
      paywallDetected: false,
      assertionCandidate: null,
      outcome: 'blocked',
      error: null,
      bodySha256: null,
    },
  };
  const browserEvent: ValidationEvent = {
    schemaVersion: VALIDATION_SCHEMA_VERSION,
    id: 'validation-browser-content',
    targetId: entry.id,
    validatorVersion: 'manual-browser-review-v1',
    result: {
      checkedAt: '2026-10-06T00:01:00.000Z',
      finalUrl: entry.url,
      redirectChain: [entry.url],
      httpStatus: null,
      observedCategories: [],
      assertionPresent: true,
      authenticationDetected: false,
      paywallDetected: false,
      assertionCandidate: entry.assertion,
      outcome: 'reachable',
      error: null,
      bodySha256: null,
    },
  };
  const decision: CorpusDecision = {
    schemaVersion: DECISION_SCHEMA_VERSION,
    id: 'decision-combined-evidence',
    targetId: entry.id,
    decidedAt: '2026-10-06T00:02:00.000Z',
    status: 'eligible',
    reasonCode: null,
    detail: null,
    actor: 'test',
    validationIds: [categoryEvent.id, browserEvent.id],
  };

  const [materialized] = assertCorpusInvariants([entry], [decision], [categoryEvent, browserEvent], taxonomy, {
    enforceCategoryMinimums: false,
  });
  assert.equal(materialized.status, 'eligible');
  assert.equal(materialized.lastValidationId, browserEvent.id);
});

test('taxonomy-driven Crawlora classification prefers a specific bot manager over a generic CDN', async () => {
  const taxonomy = await loadTaxonomy();
  assert.equal(
    classifyCrawloraRow(
      {
        domain: 'example.com',
        rank: 1,
        reachable: true,
        protected: true,
        final_url: 'https://example.com/',
        status: 200,
        vendors: ['Cloudflare', 'DataDome'],
      },
      taxonomy,
    ),
    'datadome',
  );
});
