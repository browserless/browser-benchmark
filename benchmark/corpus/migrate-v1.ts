import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { canonicalizeUrl, registrableDomain } from './canonical-url.js';
import { writeDecisions, writeEntries, writeValidationEvents } from './io.js';
import {
  CORPUS_SCHEMA_VERSION,
  DECISION_SCHEMA_VERSION,
  VALIDATION_SCHEMA_VERSION,
  blockMechanismSchema,
  confidenceSchema,
  corpusStatusSchema,
  pageTypeSchema,
  type CorpusDecision,
  type CorpusEntry,
  type ValidationEvent,
} from './schema.js';

const legacyValidationSchema = z.object({
  checkedAt: z.iso.datetime(),
  finalUrl: z.url().nullable(),
  httpStatus: z.number().int().min(0).max(599).nullable(),
  observedVendors: z.array(z.string()),
  assertionPresent: z.boolean().nullable(),
  outcome: z.enum(['reachable', 'blocked', 'unreachable', 'redirected', 'error']),
  error: z.string().nullable(),
});

const legacyEntrySchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string(),
  url: z.url(),
  domain: z.string(),
  vendor: z.string(),
  mechanisms: z.array(blockMechanismSchema),
  pageType: pageTypeSchema,
  industry: z.string().nullable(),
  containsText: z.string().nullable(),
  classificationConfidence: confidenceSchema,
  status: corpusStatusSchema,
  quarantineReason: z.string().nullable(),
  sourceId: z.string(),
  sourceRank: z.number().nullable(),
  sourceProbedAt: z.iso.datetime().nullable(),
  detectedVendors: z.array(z.string()),
  lastVerifiedAt: z.iso.datetime().nullable(),
  validation: legacyValidationSchema.nullable(),
  note: z.string().nullable(),
});

const legacyReportSchema = z.object({
  id: z.string(),
  validation: legacyValidationSchema,
});

function stableId(prefix: string, ...parts: string[]): string {
  return `${prefix}-${createHash('sha256').update(parts.join(':')).digest('hex').slice(0, 20)}`;
}

async function main(): Promise<void> {
  const args = parseArgs({
    options: {
      input: { type: 'string', default: 'benchmark/corpus/data/stealth-urls.ndjson' },
      validation: { type: 'string', default: 'benchmark/corpus/validation/2026-09-09.ndjson' },
      entries: { type: 'string', default: 'benchmark/corpus/data/entries.ndjson' },
      decisions: { type: 'string', default: 'benchmark/corpus/state/decisions.ndjson' },
      events: { type: 'string', default: 'benchmark/corpus/validation/events.ndjson' },
    },
  });
  const legacyEntries = (await readFile(args.values.input!, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => legacyEntrySchema.parse(JSON.parse(line)));
  const reports = (await readFile(args.values.validation!, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => legacyReportSchema.parse(JSON.parse(line)));
  const reportById = new Map(reports.map((report) => [report.id, report.validation]));

  const entries: CorpusEntry[] = [];
  const decisions: CorpusDecision[] = [];
  const validations: ValidationEvent[] = [];
  for (const legacy of legacyEntries) {
    const firstSeenAt = legacy.sourceProbedAt ?? legacy.lastVerifiedAt ?? '2026-09-09T17:40:00.000Z';
    const url = canonicalizeUrl(legacy.url);
    entries.push({
      schemaVersion: CORPUS_SCHEMA_VERSION,
      id: legacy.id,
      url,
      domain: registrableDomain(url),
      category: legacy.vendor,
      mechanisms: legacy.mechanisms,
      pageType: legacy.pageType,
      industry: legacy.industry,
      assertion: legacy.containsText ? { type: 'contains-text', value: legacy.containsText, source: 'curated' } : null,
      classificationConfidence: legacy.classificationConfidence,
      classificationEvidence: [
        {
          type: 'source-report',
          value: (legacy.detectedVendors.length > 0 ? legacy.detectedVendors : [legacy.vendor]).join('|'),
          sourceId: legacy.sourceId,
          observedAt: firstSeenAt,
        },
      ],
      provenance: [{ sourceId: legacy.sourceId, sourceRecordId: legacy.domain, firstSeenAt }],
      note: legacy.note,
    });

    const report = reportById.get(legacy.id);
    const migrated = report ?? legacy.validation;
    let validationId: string | null = null;
    if (migrated) {
      validationId = stableId('validation', legacy.id, migrated.checkedAt, 'legacy-passive');
      validations.push({
        schemaVersion: VALIDATION_SCHEMA_VERSION,
        id: validationId,
        targetId: legacy.id,
        validatorVersion: 'legacy-passive-v1',
        result: {
          checkedAt: migrated.checkedAt,
          finalUrl: migrated.finalUrl ? canonicalizeUrl(migrated.finalUrl) : null,
          redirectChain: [...new Set([url, ...(migrated.finalUrl ? [canonicalizeUrl(migrated.finalUrl)] : [])])],
          httpStatus: migrated.httpStatus,
          observedCategories: migrated.observedVendors,
          assertionPresent: migrated.assertionPresent,
          authenticationDetected: false,
          paywallDetected: false,
          assertionCandidate: null,
          outcome: migrated.outcome,
          error: migrated.error,
          bodySha256: null,
        },
      });
    } else if (legacy.status === 'eligible' && legacy.lastVerifiedAt) {
      validationId = stableId('validation', legacy.id, legacy.lastVerifiedAt, 'curated-migration');
      validations.push({
        schemaVersion: VALIDATION_SCHEMA_VERSION,
        id: validationId,
        targetId: legacy.id,
        validatorVersion: 'protected-targets-v4-migration',
        result: {
          checkedAt: legacy.lastVerifiedAt,
          finalUrl: url,
          redirectChain: [url],
          httpStatus: null,
          observedCategories: [legacy.vendor],
          assertionPresent: true,
          authenticationDetected: false,
          paywallDetected: false,
          assertionCandidate: legacy.containsText
            ? { type: 'contains-text', value: legacy.containsText, source: 'curated' }
            : null,
          outcome: 'reachable',
          error: null,
          bodySha256: null,
        },
      });
    }
    decisions.push({
      schemaVersion: DECISION_SCHEMA_VERSION,
      id: stableId('decision', legacy.id, firstSeenAt, legacy.status),
      targetId: legacy.id,
      decidedAt: legacy.lastVerifiedAt ?? firstSeenAt,
      status: legacy.status,
      reasonCode: legacy.status === 'quarantined' ? 'other' : null,
      detail: legacy.quarantineReason,
      actor: 'migration-v1',
      validationIds: validationId && legacy.status === 'eligible' ? [validationId] : [],
    });
  }

  await writeEntries(args.values.entries!, entries);
  await writeDecisions(args.values.decisions!, decisions);
  await writeValidationEvents(args.values.events!, validations);
  console.log(
    JSON.stringify({ entries: entries.length, decisions: decisions.length, validations: validations.length }),
  );
}

if (process.argv[1] && basename(fileURLToPath(import.meta.url)) === basename(process.argv[1])) await main();
