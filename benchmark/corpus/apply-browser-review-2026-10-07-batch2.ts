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

const REVIEWED_AT = new Date('2026-10-07T17:00:00.000Z');
const ACTOR = 'codex-browser-review-2026-10-07';
const VALIDATOR_VERSION = 'manual-browser-review-v3';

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
};

const promotions: Promotion[] = [
  {
    targetId: 'crawlora-9c25798ae362f9b3',
    finalUrl: 'https://www.aveda.co.uk/',
    assertion: {
      type: 'contains-text',
      value: 'Vegan Hair Products, Shampoos, Conditioners & Salons | Aveda',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-akamai-2106c652c2',
    finalUrl: 'https://www.vrbo.com/',
    assertion: {
      type: 'contains-text',
      value: 'Vrbo | Book Your Vacation Home Rentals: Beach Houses, Cabins, Condos & More',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-akamai-54c167bccb',
    finalUrl: 'https://www.iberdrola.com/',
    assertion: { type: 'contains-text', value: 'Hacia un futuro eléctrico', source: 'heading' },
  },
  {
    targetId: 'crawlora-akamai-6051734c96',
    finalUrl: 'https://www.gu-global.com/jp/ja/',
    assertion: {
      type: 'contains-text',
      value: 'GU(ジーユー)公式 レディースファッション通販サイト',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-akamai-8ef7f37628',
    finalUrl: 'https://www.dubaidutyfree.com/',
    assertion: { type: 'contains-text', value: 'Dubai Duty Free', source: 'heading' },
  },
  {
    targetId: 'crawlora-akamai-96b9a858f8',
    finalUrl: 'https://www.citibank.co.kr/ComMainCnts0100.act',
    assertion: { type: 'contains-text', value: '씨티은행 메인', source: 'heading' },
  },
  {
    targetId: 'crawlora-akamai-9fdcb1fc34',
    finalUrl: 'https://www.pbpartners.com/',
    assertion: { type: 'contains-text', value: 'Become an Insurance Advisor', source: 'heading' },
  },
  {
    targetId: 'crawlora-akamai-a13ad92b90',
    finalUrl: 'https://www.nh-collection.com/en',
    assertion: {
      type: 'contains-text',
      value: 'NH Collection: book now with the best price guarantee!',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-akamai-a2226c102e',
    finalUrl: 'https://ajet.com/tr',
    assertion: { type: 'contains-text', value: 'AJet - Ana Sayfa', source: 'document-title' },
  },
  {
    targetId: 'crawlora-akamai-b987b99cfd',
    finalUrl: 'https://www.fresh.com/us/home',
    assertion: {
      type: 'contains-text',
      value: 'Skin Care, Body Care and Fragrances | Fresh',
      source: 'document-title',
    },
  },
];

const quarantines: Quarantine[] = [
  {
    targetId: 'crawlora-akamai-3a063fff26',
    finalUrl: 'https://jp.misumi-ec.com/top/',
    reasonCode: 'dead-page',
    detail: 'Browser review landed on a PAGE NOT FOUND (Error 404) page.',
  },
  {
    targetId: 'crawlora-akamai-70b5b5e364',
    finalUrl: 'https://alphas-web.jp/portale/login.html',
    reasonCode: 'dead-page',
    detail: 'Browser review found a notice that the service ended in March 2026.',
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
        authenticationDetected: false,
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
