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

const REVIEWED_AT = new Date('2026-10-07T18:00:00.000Z');
const ACTOR = 'codex-browser-review-2026-10-07';
const VALIDATOR_VERSION = 'manual-browser-review-v4';

type Promotion = {
  targetId: string;
  finalUrl: string;
  assertion: ContentAssertion;
};

type Quarantine = {
  targetId: string;
  finalUrl: string;
  reasonCode: QuarantineReasonCode;
  detail: string;
  authenticationDetected?: boolean;
};

const promotions: Promotion[] = [
  {
    targetId: 'crawlora-2b37b5c93487169d',
    finalUrl: 'https://www.mepega.com.br/',
    assertion: { type: 'contains-text', value: 'Ame como quiser', source: 'heading' },
  },
  {
    targetId: 'crawlora-60cc6dfad79a0a44',
    finalUrl: 'https://web.zepeto.me/en',
    assertion: { type: 'contains-text', value: 'ZEPETO', source: 'document-title' },
  },
  {
    targetId: 'crawlora-80117fbccc041c95',
    finalUrl: 'https://www.foundandsons.com/',
    assertion: {
      type: 'contains-text',
      value: 'Found and Sons Funeral Chapels & Cremation Service',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-cloudflare-0285b95293',
    finalUrl: 'https://www.makemesurprise.com/',
    assertion: {
      type: 'contains-text',
      value: 'Custom Face Blankets, Pajamas & Swimwear | Make Me Surprise',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-cloudflare-138841194d',
    finalUrl: 'https://bucco.com.ar/',
    assertion: { type: 'contains-text', value: 'Bucco', source: 'document-title' },
  },
  {
    targetId: 'crawlora-cloudflare-8bc832089d',
    finalUrl: 'https://hapiarabic.com/',
    assertion: { type: 'contains-text', value: 'كون صداقات وإظهر نفسك', source: 'heading' },
  },
  {
    targetId: 'crawlora-cloudflare-df633429db',
    finalUrl: 'https://www.stephens.com/',
    assertion: {
      type: 'contains-text',
      value: 'Stephens: Trusted Investment Banking That Spans Generations | Stephens',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-cloudflare-283b35b904',
    finalUrl: 'https://www.tooltester.com/en/',
    assertion: {
      type: 'contains-text',
      value: 'Create a Website and Grow It! We Review the Best Web Tools',
      source: 'document-title',
    },
  },
];

const quarantines: Quarantine[] = [
  {
    targetId: 'crawlora-cloudflare-8dcbe5f335',
    finalUrl: 'https://delawarevalleyjournal.com/',
    reasonCode: 'dead-page',
    detail: 'Browser review found an archived-site notice stating that the publication is no longer active.',
  },
  {
    targetId: 'crawlora-75989465a5bd1f47',
    finalUrl: 'https://asesdelnorte.com/jugadores/index.php',
    reasonCode: 'authentication-required',
    detail: 'Browser review redirected to a private-site login that requires user credentials.',
    authenticationDetected: true,
  },
  {
    targetId: 'crawlora-cloudflare-6bc8c97630',
    finalUrl: 'https://temrust.com.tr/',
    reasonCode: 'dead-page',
    detail: 'Browser review found a server-generated 404 Not Found page.',
  },
];

function id(prefix: string, ...parts: string[]): string {
  return `${prefix}-${createHash('sha256').update(parts.join(':')).digest('hex').slice(0, 20)}`;
}

async function main(): Promise<void> {
  const entriesPath = 'benchmark/corpus/data/entries.ndjson';
  const decisionsPath = 'benchmark/corpus/state/decisions.ndjson';
  const eventsPath = 'benchmark/corpus/validation/events.ndjson';
  const [entries, decisions, events] = await Promise.all([
    readEntries(entriesPath),
    readDecisions(decisionsPath),
    readValidationEvents(eventsPath),
  ]);
  const expectedEvents = promotions.length + quarantines.length;
  const existing = events.filter(({ validatorVersion }) => validatorVersion === VALIDATOR_VERSION);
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

  for (const [index, promotion] of promotions.entries()) {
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
          ['reachable', 'redirected'].includes(result.outcome),
      )
      .sort((a, b) => b.result.checkedAt.localeCompare(a.result.checkedAt))[0];
    if (!categoryEvidence) throw new Error(`${entry.id} has no category evidence for ${entry.category}`);
    const checkedAt = new Date(REVIEWED_AT.getTime() + index * 2_000).toISOString();
    const eventId = id('validation', entry.id, checkedAt, VALIDATOR_VERSION);
    const redirected = entry.url !== promotion.finalUrl;
    newEvents.push({
      schemaVersion: VALIDATION_SCHEMA_VERSION,
      id: eventId,
      targetId: entry.id,
      validatorVersion: VALIDATOR_VERSION,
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
      actor: ACTOR,
      validationIds: [categoryEvidence.id, eventId],
    });
  }

  for (const [offset, quarantine] of quarantines.entries()) {
    const position = entryIndex.get(quarantine.targetId);
    if (position === undefined) throw new Error(`Unknown target ${quarantine.targetId}`);
    const entry = entries[position];
    const checkedAt = new Date(REVIEWED_AT.getTime() + (promotions.length + offset) * 2_000).toISOString();
    const eventId = id('validation', entry.id, checkedAt, VALIDATOR_VERSION);
    newEvents.push({
      schemaVersion: VALIDATION_SCHEMA_VERSION,
      id: eventId,
      targetId: entry.id,
      validatorVersion: VALIDATOR_VERSION,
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
      actor: ACTOR,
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
      { applied: true, reviewed: expectedEvents, promoted: promotions.length, quarantined: quarantines.length },
      null,
      2,
    ),
  );
}

await main();
