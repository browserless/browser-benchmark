import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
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

const REVIEWED_AT = new Date('2026-10-06T20:00:00.000Z');
const ACTOR = 'browser-review';
const VALIDATOR_VERSION = 'manual-browser-review-v1';

type ReviewQueueRow = {
  targetId: string;
  url: string;
  category: string;
  assertionCandidate: ContentAssertion | null;
  reviewState: string;
};

type QuarantineFinding = {
  reasonCode: QuarantineReasonCode;
  detail: string;
};

const replacements = new Map<string, ContentAssertion>([
  [
    'https://carergateway.gov.au/',
    { type: 'contains-text', value: 'Emotional and practical services for carers.', source: 'heading' },
  ],
  [
    'https://eddiev.com/',
    { type: 'contains-text', value: "Eddie V's | Prime Quality Seafood Restaurant", source: 'document-title' },
  ],
  [
    'https://lot.com/',
    { type: 'contains-text', value: 'LOT Polish Airlines | Book Airline Tickets | LOT.com', source: 'document-title' },
  ],
  ['https://www.officebanking.cl/', { type: 'contains-text', value: 'Office Banking', source: 'document-title' }],
  [
    'https://www.vanguardcharitable.org/',
    { type: 'contains-text', value: 'The Vanguard Charitable donor-advised fund (DAF)', source: 'heading' },
  ],
  [
    'https://breweryarts.co.uk/',
    {
      type: 'contains-text',
      value: 'Welcome to world-class cinema, live music, theatre and creativity in Kendal, Cumbria',
      source: 'curated',
    },
  ],
  [
    'https://craftsmanhardware.com.au/',
    { type: 'contains-text', value: 'A PASSION FOR PROVIDING QUALITY.', source: 'heading' },
  ],
  [
    'https://navmii.com/',
    { type: 'contains-text', value: 'Navmii is a Navigation & Mapping Company', source: 'heading' },
  ],
  [
    'https://ogretmenevde.com.tr/',
    {
      type: 'contains-text',
      value: 'Öğretmen Evde | İlkokul Yayınları | İlkokul Online Eğitim',
      source: 'document-title',
    },
  ],
  ['https://www.jkb.com/', { type: 'contains-text', value: 'JKB - Jordan Kuwait Bank', source: 'document-title' }],
  ['https://buffaloes.co.jp/', { type: 'contains-text', value: 'オリックス・バファローズ', source: 'document-title' }],
  ['https://ophiropt.com/', { type: 'contains-text', value: 'Ophir Optronics Solutions', source: 'document-title' }],
  [
    'https://softbankhawks.co.jp/',
    { type: 'contains-text', value: '福岡ソフトバンクホークス', source: 'document-title' },
  ],
  [
    'https://www.littlefox.com/',
    {
      type: 'contains-text',
      value: 'Little Fox - Little Fox Animated Stories for English Learners',
      source: 'document-title',
    },
  ],
]);

const quarantines = new Map<string, QuarantineFinding>([
  [
    'https://ourtesco.com/',
    {
      reasonCode: 'authentication-required',
      detail: 'Browser review redirected directly to a OneLogin authentication page.',
    },
  ],
  [
    'https://tconnect.jp/',
    {
      reasonCode: 'redirect-drift',
      detail: 'Browser review redirected across registrable domains from tconnect.jp to toyota.jp.',
    },
  ],
  [
    'https://www.moozcobranca.com.br/',
    { reasonCode: 'authentication-required', detail: 'Browser review exposed only a credential form and CAPTCHA.' },
  ],
  [
    'https://www.portalstellantis.com.br/',
    { reasonCode: 'authentication-required', detail: 'Browser review exposed a restricted supplier login.' },
  ],
  [
    'https://crorepwahere.in/',
    {
      reasonCode: 'unsafe-content',
      detail: 'Browser review identified a gambling game, excluded by corpus safety policy.',
    },
  ],
  [
    'https://googletogoogle.com/',
    {
      reasonCode: 'dead-page',
      detail: 'Browser review found a generated default hosting placeholder rather than a real site.',
    },
  ],
  [
    'https://bahsegel.com/',
    { reasonCode: 'unsafe-content', detail: 'Browser review identified a gambling site with splash-only content.' },
  ],
]);

const holdCandidates = new Map<string, string>([
  [
    'https://platincdn.com/',
    'Browser review showed only a PlatinCDN splash logo, insufficient for a real-content assertion.',
  ],
]);

const finalUrlOverrides = new Map<string, string>([
  ['https://atlantaga.gov/', 'https://www.atlantaga.gov/'],
  ['https://carergateway.gov.au/', 'https://www.carergateway.gov.au/'],
  ['https://citidirect.com/', 'https://www.citidirect.com/cdhome'],
  ['https://eddiev.com/', 'https://www.eddiev.com/'],
  ['https://lot.com/', 'https://www.lot.com/us/en'],
  ['https://manulife.co.jp/', 'https://www.manulife.co.jp/ja/individual.html'],
  ['https://nseindia.com/', 'https://www.nseindia.com/'],
  ['https://ourtesco.com/', 'https://login.ourtesco.com/login2/'],
  ['https://tconnect.jp/', 'https://toyota.jp/tconnectservice/'],
  ['https://tsuku2.jp/', 'https://home.tsuku2.jp/'],
  ['https://vail.gov/', 'https://www.vail.gov/'],
  ['https://www.micard.co.jp/', 'https://www2.micard.co.jp/index.html'],
  ['https://www.moozcobranca.com.br/', 'https://www.moozcobranca.com.br/servlet/hsiscobra'],
  ['https://www.muji.com/', 'https://www.muji.com/jp/ja/store'],
  ['https://www.officebanking.cl/', 'https://empresas.officebanking.cl/'],
  ['https://www.portalstellantis.com.br/', 'https://www.portalstellantis.com.br/login'],
  ['https://www.watsmall.com/', 'https://www.watsmall.com/zh-hk/'],
  ['https://barfers-wellfood.de/', 'https://www.barfers-wellfood.de/'],
  ['https://breweryarts.co.uk/', 'https://www.breweryarts.co.uk/'],
  ['https://curvykate.com/', 'https://www.curvykate.com/'],
  ['https://desincha.com.br/', 'https://www.desincha.com.br/'],
  ['https://djiusa.com/', 'https://www.djiusa.com/'],
  ['https://felix.net/', 'https://www.felix.net/'],
  ['https://gluegun.com/', 'https://www.gluegun.com/'],
  ['https://headbangersports.com/', 'https://www.headbangersports.com/'],
  ['https://kukirin-scooter.com/', 'https://www.kukirin-scooter.com/'],
  ['https://kybun.swiss/', 'https://us.kybun.swiss/'],
  ['https://mommywholesale.com/', 'https://www.mommywholesale.com/'],
  ['https://navmii.com/', 'https://www.navmii.com/'],
  ['https://ogretmenevde.com.tr/', 'https://www.ogretmenevde.com.tr/'],
  ['https://pfannenprofis.com/', 'https://www.pfannenprofis.com/'],
  ['https://spell.co/', 'https://usa.spell.co/'],
  ['https://bahsegel.com/', 'https://www.bahsegel.com/'],
  ['https://buffaloes.co.jp/', 'https://www.buffaloes.co.jp/'],
  ['https://douyu.com/', 'https://www.douyu.com/'],
  ['https://ophiropt.com/', 'https://www.ophiropt.com/en/'],
  ['https://softbankhawks.co.jp/', 'https://www.softbankhawks.co.jp/'],
]);

function id(prefix: string, ...parts: string[]): string {
  return `${prefix}-${createHash('sha256').update(parts.join(':')).digest('hex').slice(0, 20)}`;
}

function decodeEntities(value: string): string {
  // '&amp;' goes last, so a decoded '&' is never decoded again ('&amp;quot;' stays '&quot;').
  return value
    .replaceAll('&reg;', '®')
    .replaceAll('&ndash;', '–')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ')
    .trim();
}

async function main(): Promise<void> {
  const entriesPath = 'benchmark/corpus/data/entries.ndjson';
  const decisionsPath = 'benchmark/corpus/state/decisions.ndjson';
  const eventsPath = 'benchmark/corpus/validation/events.ndjson';
  const queuePath = 'benchmark/corpus/generated/review-queue.ndjson';
  const [entries, decisions, events, queueText] = await Promise.all([
    readEntries(entriesPath),
    readDecisions(decisionsPath),
    readValidationEvents(eventsPath),
    readFile(queuePath, 'utf8'),
  ]);

  const priorBrowserEvents = events.filter(({ validatorVersion }) => validatorVersion === VALIDATOR_VERSION);
  if (priorBrowserEvents.length === 67) {
    console.log(JSON.stringify({ applied: false, reason: 'browser review already applied', reviewed: 67 }, null, 2));
    return;
  }
  if (priorBrowserEvents.length !== 0) {
    throw new Error(`Found partial browser review with ${priorBrowserEvents.length} events; refusing to append`);
  }

  const reviewRows = queueText
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ReviewQueueRow)
    .filter(({ reviewState }) => reviewState === 'ready-for-human-review');
  if (reviewRows.length !== 67) throw new Error(`Expected 67 review-ready targets, found ${reviewRows.length}`);

  const entryIndex = new Map(entries.map((entry, index) => [entry.id, index]));
  const eventIds = new Set(events.map(({ id: eventId }) => eventId));
  const decisionIds = new Set(decisions.map(({ id: decisionId }) => decisionId));
  const newEvents: ValidationEvent[] = [];
  const newDecisions: CorpusDecision[] = [];
  const summary = { promoted: 0, quarantined: 0, held: 0 };

  for (const [index, row] of reviewRows.entries()) {
    const entryPosition = entryIndex.get(row.targetId);
    if (entryPosition === undefined) throw new Error(`Unknown target ${row.targetId}`);
    const entry = entries[entryPosition];
    const finalUrl = finalUrlOverrides.get(row.url) ?? row.url;
    const quarantine = quarantines.get(row.url);
    const holdDetail = holdCandidates.get(row.url);
    const replacement = replacements.get(row.url);
    const fallbackAssertion = row.assertionCandidate
      ? { ...row.assertionCandidate, value: decodeEntities(row.assertionCandidate.value) }
      : null;
    const assertion = replacement ?? fallbackAssertion;
    const checkedAt = new Date(REVIEWED_AT.getTime() + index * 2_000).toISOString();
    const browserEventId = id('validation', row.targetId, checkedAt, VALIDATOR_VERSION);
    const redirectChain = finalUrl === row.url ? [row.url] : [row.url, finalUrl];
    const browserEvent: ValidationEvent = {
      schemaVersion: VALIDATION_SCHEMA_VERSION,
      id: browserEventId,
      targetId: row.targetId,
      validatorVersion: VALIDATOR_VERSION,
      result: {
        checkedAt,
        finalUrl,
        redirectChain,
        httpStatus: null,
        observedCategories: [],
        assertionPresent: quarantine || holdDetail ? null : true,
        authenticationDetected: quarantine?.reasonCode === 'authentication-required',
        paywallDetected: false,
        assertionCandidate: quarantine || holdDetail ? null : assertion,
        outcome: finalUrl === row.url ? 'reachable' : 'redirected',
        error: quarantine?.detail ?? holdDetail ?? null,
        bodySha256: null,
      },
    };
    if (eventIds.has(browserEventId)) throw new Error(`Duplicate browser event ${browserEventId}`);
    eventIds.add(browserEventId);
    newEvents.push(browserEvent);

    if (holdDetail) {
      summary.held += 1;
      continue;
    }

    const decidedAt = new Date(new Date(checkedAt).getTime() + 1_000).toISOString();
    if (quarantine) {
      const decisionId = id('decision', row.targetId, decidedAt, 'quarantined');
      if (decisionIds.has(decisionId)) throw new Error(`Duplicate decision ${decisionId}`);
      decisionIds.add(decisionId);
      newDecisions.push({
        schemaVersion: DECISION_SCHEMA_VERSION,
        id: decisionId,
        targetId: row.targetId,
        decidedAt,
        status: 'quarantined',
        reasonCode: quarantine.reasonCode,
        detail: quarantine.detail,
        actor: ACTOR,
        validationIds: [browserEventId],
      });
      summary.quarantined += 1;
      continue;
    }

    if (!assertion) throw new Error(`${row.targetId} has no browser-reviewed assertion`);
    const categoryEvidence = events
      .filter(
        ({ targetId, result }) =>
          targetId === row.targetId &&
          result.observedCategories.includes(entry.category) &&
          !result.authenticationDetected &&
          !result.paywallDetected &&
          ['reachable', 'redirected', 'blocked'].includes(result.outcome),
      )
      .sort((a, b) => b.result.checkedAt.localeCompare(a.result.checkedAt))[0];
    if (!categoryEvidence) throw new Error(`${row.targetId} has no category evidence for ${entry.category}`);

    entries[entryPosition] = {
      ...entry,
      assertion,
      classificationConfidence:
        entry.classificationConfidence === 'source-reported' ? 'medium' : entry.classificationConfidence,
    };
    const decisionId = id('decision', row.targetId, decidedAt, 'eligible');
    if (decisionIds.has(decisionId)) throw new Error(`Duplicate decision ${decisionId}`);
    decisionIds.add(decisionId);
    newDecisions.push({
      schemaVersion: DECISION_SCHEMA_VERSION,
      id: decisionId,
      targetId: row.targetId,
      decidedAt,
      status: 'eligible',
      reasonCode: null,
      detail:
        'Manual browser review verified genuine public content and a stable assertion; category evidence is linked separately.',
      actor: ACTOR,
      validationIds: [categoryEvidence.id, browserEventId],
    });
    summary.promoted += 1;
  }

  await Promise.all([
    writeEntries(entriesPath, entries),
    writeDecisions(decisionsPath, [...decisions, ...newDecisions]),
    writeValidationEvents(eventsPath, [...events, ...newEvents]),
  ]);
  console.log(JSON.stringify({ applied: true, reviewed: reviewRows.length, ...summary }, null, 2));
}

await main();
