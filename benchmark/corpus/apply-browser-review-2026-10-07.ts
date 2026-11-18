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

const REVIEWED_AT = new Date('2026-10-07T16:00:00.000Z');
const ACTOR = 'codex-browser-review-2026-10-07';
const VALIDATOR_VERSION = 'manual-browser-review-v2';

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
    targetId: 'crawlora-0068f4e4add401cd',
    finalUrl: 'https://www.stepstone.de/onboarding?onboardingSource=hp-redirect',
    assertion: {
      type: 'contains-text',
      value: 'Gezielter suchen. Schneller bewerben. Job finden.',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-63f4b3fb8cd09c23',
    finalUrl: 'https://www.tvsmotor.com/',
    assertion: {
      type: 'contains-text',
      value: 'Best Two Wheeler In India- Bike, Scooter, Motorcycle | TVS Motor',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-0b78934b310eb04c',
    finalUrl: 'https://www.immotop.lu/',
    assertion: {
      type: 'contains-text',
      value: 'Maisons et appartements à vendre - IMMOTOP.LU',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-115851aa6541922d',
    finalUrl: 'https://www.brady.eu/',
    assertion: {
      type: 'contains-text',
      value: 'Brady Europe | Industrial Printers, Labels, Signs, Lockout & More',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-1df7b4323865562f',
    finalUrl: 'https://www.patientpower.info/',
    assertion: { type: 'contains-text', value: 'A Community of Cancer Experts', source: 'heading' },
  },
  {
    targetId: 'crawlora-37347cee6c6964b9',
    finalUrl: 'https://www.thebody.com/',
    assertion: { type: 'contains-text', value: 'TheBody: The HIV/AIDS Resource', source: 'heading' },
  },
  {
    targetId: 'crawlora-ff23b3c328f248fe',
    finalUrl: 'https://www.syensqo.com/en/',
    assertion: {
      type: 'contains-text',
      value: 'Specialty Materials & Advanced Technologies | Syensqo',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-57ae9b0d57',
    finalUrl: 'https://www.hella.com/en/',
    assertion: { type: 'contains-text', value: 'Welcome to FORVIA HELLA!', source: 'heading' },
  },
  {
    targetId: 'crawlora-perimeterx-8ffa3c69eb',
    finalUrl: 'https://www.citilink.co.id/',
    assertion: { type: 'contains-text', value: 'Cari Penerbangan', source: 'heading' },
  },
  {
    targetId: 'crawlora-perimeterx-906aa418e1',
    finalUrl: 'https://www.baslerweb.com/en-us/',
    assertion: {
      type: 'contains-text',
      value: 'We Give Technology the Power of Sight',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-perimeterx-cdecb6c89f',
    finalUrl: 'https://www.teijin.co.jp/',
    assertion: { type: 'contains-text', value: '帝人株式会社', source: 'document-title' },
  },
  {
    targetId: 'crawlora-perimeterx-ce699128c9',
    finalUrl: 'https://www.mt.com/br/pt/home.html',
    assertion: {
      type: 'contains-text',
      value: 'Balanças para Indústria, Laboratório e Varejo - METTLER TOLEDO',
      source: 'document-title',
    },
  },
];

const quarantines: Quarantine[] = [
  {
    targetId: 'crawlora-1b6bbd9dc9d2fa2a',
    finalUrl: 'https://www.entertainmentcadeau.nl/',
    reasonCode: 'dead-page',
    detail: 'Browser review found a discontinued service page stating that EntertainmentCadeau has stopped.',
  },
  {
    targetId: 'crawlora-kasada-33e8a74ba7',
    finalUrl: 'https://www.hyatt.com/ja-JP/home',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from hyatt.co.jp to hyatt.com.',
  },
  {
    targetId: 'crawlora-kasada-b056000610',
    finalUrl: 'https://www.hyatt.com/dream-hotels/en-US',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from dreamhotels.com to hyatt.com.',
  },
  {
    targetId: 'crawlora-kasada-dac3bcf294',
    finalUrl: 'https://www.hyatt.com/destination-by-hyatt/en-US',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from destinationhotels.com to hyatt.com.',
  },
  {
    targetId: 'crawlora-kasada-ee96441ee7',
    finalUrl: 'https://www.hyatt.com/thompson-hotels/en-US',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from thompsonhotels.com to hyatt.com.',
  },
  {
    targetId: 'crawlora-kasada-fa74bccd3b',
    finalUrl: 'https://www.hyatt.com/jdv-by-hyatt/en-US',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from jdvhotels.com to hyatt.com.',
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
