import { createHash } from 'node:crypto';
import {
  readDecisions,
  readEntries,
  readValidationEvents,
  writeDecisions,
  writeEntries,
  writeValidationEvents,
} from './io.js';
import {
  DECISION_SCHEMA_VERSION,
  VALIDATION_SCHEMA_VERSION,
  type ContentAssertion,
  type CorpusDecision,
  type QuarantineReasonCode,
  type ValidationEvent,
} from './schema.js';

export type BrowserPromotion = {
  targetId: string;
  finalUrl: string;
  assertion: ContentAssertion;
};

export type BrowserQuarantine = {
  targetId: string;
  finalUrl: string;
  reasonCode: QuarantineReasonCode;
  detail: string;
  authenticationDetected?: boolean;
};

type BrowserReviewBatch = {
  reviewedAt: Date;
  actor: string;
  validatorVersion: string;
  promotions: BrowserPromotion[];
  quarantines: BrowserQuarantine[];
};

function id(prefix: string, ...parts: string[]): string {
  return `${prefix}-${createHash('sha256').update(parts.join(':')).digest('hex').slice(0, 20)}`;
}

export async function applyBrowserReviewBatch(batch: BrowserReviewBatch): Promise<void> {
  const entriesPath = 'benchmark/corpus/data/entries.ndjson';
  const decisionsPath = 'benchmark/corpus/state/decisions.ndjson';
  const eventsPath = 'benchmark/corpus/validation/events.ndjson';
  const [entries, decisions, events] = await Promise.all([
    readEntries(entriesPath),
    readDecisions(decisionsPath),
    readValidationEvents(eventsPath),
  ]);
  const expectedEvents = batch.promotions.length + batch.quarantines.length;
  const existing = events.filter(({ validatorVersion }) => validatorVersion === batch.validatorVersion);
  if (existing.length === expectedEvents) {
    console.log(
      JSON.stringify({ applied: false, reason: 'browser review already applied', reviewed: expectedEvents }, null, 2),
    );
    return;
  }
  if (existing.length !== 0) throw new Error(`Found partial browser review with ${existing.length} events`);

  const entryIndex = new Map(entries.map((entry, index) => [entry.id, index]));
  const newEvents: ValidationEvent[] = [];
  const newDecisions: CorpusDecision[] = [];

  for (const [index, promotion] of batch.promotions.entries()) {
    const position = entryIndex.get(promotion.targetId);
    if (position === undefined) throw new Error(`Unknown target ${promotion.targetId}`);
    const entry = entries[position];
    const categoryEvidence = events
      .filter(
        ({ targetId, result }) =>
          targetId === entry.id &&
          result.observedCategories.includes(entry.category) &&
          !result.authenticationDetected &&
          !result.paywallDetected &&
          ['reachable', 'redirected', 'blocked'].includes(result.outcome),
      )
      .sort((a, b) => b.result.checkedAt.localeCompare(a.result.checkedAt))[0];
    if (!categoryEvidence) throw new Error(`${entry.id} has no category evidence for ${entry.category}`);
    const checkedAt = new Date(batch.reviewedAt.getTime() + index * 2_000).toISOString();
    const eventId = id('validation', entry.id, checkedAt, batch.validatorVersion);
    const redirected = entry.url !== promotion.finalUrl;
    newEvents.push({
      schemaVersion: VALIDATION_SCHEMA_VERSION,
      id: eventId,
      targetId: entry.id,
      validatorVersion: batch.validatorVersion,
      result: {
        checkedAt,
        finalUrl: promotion.finalUrl,
        redirectChain: redirected ? [entry.url, promotion.finalUrl] : [entry.url],
        httpStatus: null,
        observedCategories: [],
        assertionPresent: true,
        authenticationDetected: false,
        paywallDetected: false,
        assertionCandidate: promotion.assertion,
        outcome: redirected ? 'redirected' : 'reachable',
        error: null,
        bodySha256: null,
      },
    });
    entries[position] = {
      ...entry,
      assertion: promotion.assertion,
      classificationConfidence:
        entry.classificationConfidence === 'source-reported' ? 'medium' : entry.classificationConfidence,
    };
    const decidedAt = new Date(new Date(checkedAt).getTime() + 1_000).toISOString();
    newDecisions.push({
      schemaVersion: DECISION_SCHEMA_VERSION,
      id: id('decision', entry.id, decidedAt, 'eligible'),
      targetId: entry.id,
      decidedAt,
      status: 'eligible',
      reasonCode: null,
      detail:
        'Manual browser review verified genuine public content and a stable assertion; category evidence is linked separately.',
      actor: batch.actor,
      validationIds: [categoryEvidence.id, eventId],
    });
  }

  for (const [offset, quarantine] of batch.quarantines.entries()) {
    const position = entryIndex.get(quarantine.targetId);
    if (position === undefined) throw new Error(`Unknown target ${quarantine.targetId}`);
    const entry = entries[position];
    const checkedAt = new Date(batch.reviewedAt.getTime() + (batch.promotions.length + offset) * 2_000).toISOString();
    const eventId = id('validation', entry.id, checkedAt, batch.validatorVersion);
    newEvents.push({
      schemaVersion: VALIDATION_SCHEMA_VERSION,
      id: eventId,
      targetId: entry.id,
      validatorVersion: batch.validatorVersion,
      result: {
        checkedAt,
        finalUrl: quarantine.finalUrl,
        redirectChain: entry.url === quarantine.finalUrl ? [entry.url] : [entry.url, quarantine.finalUrl],
        httpStatus: null,
        observedCategories: [],
        assertionPresent: null,
        authenticationDetected: quarantine.authenticationDetected ?? false,
        paywallDetected: false,
        assertionCandidate: null,
        outcome: entry.url === quarantine.finalUrl ? 'reachable' : 'redirected',
        error: quarantine.detail,
        bodySha256: null,
      },
    });
    const decidedAt = new Date(new Date(checkedAt).getTime() + 1_000).toISOString();
    newDecisions.push({
      schemaVersion: DECISION_SCHEMA_VERSION,
      id: id('decision', entry.id, decidedAt, 'quarantined'),
      targetId: entry.id,
      decidedAt,
      status: 'quarantined',
      reasonCode: quarantine.reasonCode,
      detail: quarantine.detail,
      actor: batch.actor,
      validationIds: [eventId],
    });
  }

  await Promise.all([
    writeEntries(entriesPath, entries),
    writeDecisions(decisionsPath, [...decisions, ...newDecisions]),
    writeValidationEvents(eventsPath, [...events, ...newEvents]),
  ]);
  console.log(
    JSON.stringify(
      {
        applied: true,
        reviewed: expectedEvents,
        promoted: batch.promotions.length,
        quarantined: batch.quarantines.length,
      },
      null,
      2,
    ),
  );
}
