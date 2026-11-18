import { createHash } from 'node:crypto';
import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';
import {
  readDecisions,
  readEntries,
  readValidationEvents,
  writeDecisions,
  writeEntries,
  writeValidationEvents,
} from './io.js';
import {
  CORPUS_SCHEMA_VERSION,
  DECISION_SCHEMA_VERSION,
  VALIDATION_SCHEMA_VERSION,
  type CorpusDecision,
  type CorpusEntry,
  type ValidationEvent,
} from './schema.js';

const targetId = 'manual-kasada-nike-home-20261008';
const discoveredAt = '2026-10-08T04:21:55.344Z';
const sourceId = 'manual-kasada-discovery-2026-10-08';

function id(prefix: string, ...parts: string[]): string {
  return `${prefix}-${createHash('sha256').update(parts.join(':')).digest('hex').slice(0, 20)}`;
}

const entry: CorpusEntry = {
  schemaVersion: CORPUS_SCHEMA_VERSION,
  id: targetId,
  url: 'https://www.nike.com/',
  domain: 'nike.com',
  category: 'kasada',
  mechanisms: ['bot-management', 'browser-fingerprint', 'closed-vm', 'waf'],
  pageType: 'homepage',
  industry: 'retail',
  assertion: null,
  classificationConfidence: 'high',
  classificationEvidence: [
    {
      type: 'manual',
      value: 'Provider-neutral HTTP validation observed Akamai and Kasada; taxonomy priority selects Kasada.',
      sourceId,
      observedAt: discoveredAt,
    },
  ],
  provenance: [{ sourceId, sourceRecordId: 'https://www.nike.com/', firstSeenAt: discoveredAt }],
  note: 'Manually sourced to expand the Kasada category; requires independent rendered-content review.',
};

const categoryEvent: ValidationEvent = {
  schemaVersion: VALIDATION_SCHEMA_VERSION,
  id: id('validation', targetId, discoveredAt),
  targetId,
  validatorVersion: 'provider-neutral-http-v2',
  result: {
    checkedAt: discoveredAt,
    finalUrl: 'https://www.nike.com/',
    redirectChain: ['https://www.nike.com/'],
    httpStatus: 200,
    observedCategories: ['akamai', 'kasada'],
    assertionPresent: null,
    authenticationDetected: false,
    paywallDetected: false,
    assertionCandidate: {
      type: 'contains-text',
      value: 'Nike. Just Do It. Nike.com',
      source: 'document-title',
    },
    outcome: 'reachable',
    error: null,
    bodySha256: '8a9d9c136e4a4bd05f0f0e540da5ab9e58672153658268fde4b7415aca4db86c',
  },
};

const candidateDecision: CorpusDecision = {
  schemaVersion: DECISION_SCHEMA_VERSION,
  id: id('decision', targetId, discoveredAt, 'candidate'),
  targetId,
  decidedAt: discoveredAt,
  status: 'candidate',
  reasonCode: null,
  detail: 'Manually sourced candidate awaiting rendered-content review.',
  actor: 'codex-browser-review-2026-10-08',
  validationIds: [],
};

async function ensureCandidateEvidence(): Promise<void> {
  const [entries, decisions, events] = await Promise.all([
    readEntries('benchmark/corpus/data/entries.ndjson'),
    readDecisions('benchmark/corpus/state/decisions.ndjson'),
    readValidationEvents('benchmark/corpus/validation/events.ndjson'),
  ]);
  const existingEntry = entries.find(({ id }) => id === targetId);
  if (existingEntry && (existingEntry.url !== entry.url || existingEntry.category !== entry.category)) {
    throw new Error(`${targetId} exists with conflicting target facts`);
  }
  const existingUrl = entries.find(({ id: entryId, url }) => url === entry.url && entryId !== targetId);
  if (existingUrl) throw new Error(`${entry.url} already belongs to ${existingUrl.id}`);

  await Promise.all([
    existingEntry ? Promise.resolve() : writeEntries('benchmark/corpus/data/entries.ndjson', [...entries, entry]),
    decisions.some(({ id: decisionId }) => decisionId === candidateDecision.id)
      ? Promise.resolve()
      : writeDecisions('benchmark/corpus/state/decisions.ndjson', [...decisions, candidateDecision]),
    events.some(({ id: eventId }) => eventId === categoryEvent.id)
      ? Promise.resolve()
      : writeValidationEvents('benchmark/corpus/validation/events.ndjson', [...events, categoryEvent]),
  ]);
}

const promotions: BrowserPromotion[] = [
  {
    targetId,
    finalUrl: 'https://www.nike.com/',
    assertion: {
      type: 'contains-text',
      value: 'Nike. Just Do It. Nike.com',
      source: 'document-title',
    },
  },
];

await ensureCandidateEvidence();
await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-08T04:45:00.000Z'),
  actor: 'codex-browser-review-2026-10-08',
  validatorVersion: 'manual-browser-review-v14',
  promotions,
  quarantines: [],
});
