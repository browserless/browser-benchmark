import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { canonicalizeUrl, registrableDomain } from './canonical-url.js';
import { readDecisions, readEntries, readValidationEvents, writeDecisions, writeEntries } from './io.js';
import {
  CORPUS_SCHEMA_VERSION,
  DECISION_SCHEMA_VERSION,
  contentAssertionSourceSchema,
  corpusEntrySchema,
  quarantineReasonCodeSchema,
  type CorpusDecision,
} from './schema.js';
import { assertKnownCategory, loadTaxonomy } from './taxonomy.js';

function decisionId(targetId: string, decidedAt: string, status: string): string {
  return `decision-${createHash('sha256').update(`${targetId}:${decidedAt}:${status}`).digest('hex').slice(0, 20)}`;
}

async function main(): Promise<void> {
  const args = parseArgs({
    allowPositionals: true,
    options: {
      entries: { type: 'string', default: 'benchmark/corpus/data/entries.ndjson' },
      decisions: { type: 'string', default: 'benchmark/corpus/state/decisions.ndjson' },
      events: { type: 'string', default: 'benchmark/corpus/validation/events.ndjson' },
      taxonomy: { type: 'string', default: 'benchmark/corpus/taxonomy.json' },
      id: { type: 'string' },
      actor: { type: 'string' },
      detail: { type: 'string' },
      reason: { type: 'string' },
      validation: { type: 'string' },
      assertion: { type: 'string' },
      'assertion-source': { type: 'string', default: 'curated' },
      url: { type: 'string' },
      category: { type: 'string' },
      note: { type: 'string' },
      at: { type: 'string' },
      input: { type: 'string' },
    },
  });
  const [action] = args.positionals;
  if (!['add', 'promote', 'quarantine', 'restore', 'update'].includes(action ?? '')) {
    throw new Error('usage: corpus:manage <add|promote|quarantine|restore|update> --id <target-id> --actor <name>');
  }
  if (!args.values.actor) throw new Error('--actor is required');
  const [entries, decisions, validations, taxonomy] = await Promise.all([
    readEntries(args.values.entries!),
    readDecisions(args.values.decisions!),
    readValidationEvents(args.values.events!),
    loadTaxonomy(args.values.taxonomy!),
  ]);
  if (action === 'add') {
    if (!args.values.input) throw new Error('add requires --input <entry.json>');
    const raw = JSON.parse(await readFile(args.values.input, 'utf8')) as unknown;
    const addedEntries = (Array.isArray(raw) ? raw : [raw]).map((value) => corpusEntrySchema.parse(value));
    const knownIds = new Set(entries.map(({ id }) => id));
    const knownUrls = new Set(entries.map(({ url }) => url));
    const addedDecisions: CorpusDecision[] = [];
    for (const added of addedEntries) {
      assertKnownCategory(taxonomy, added.category);
      if (knownIds.has(added.id)) throw new Error(`duplicate target id: ${added.id}`);
      if (knownUrls.has(added.url)) throw new Error(`duplicate canonical URL: ${added.url}`);
      knownIds.add(added.id);
      knownUrls.add(added.url);
      const decidedAt = args.values.at ?? added.provenance[0].firstSeenAt;
      addedDecisions.push({
        schemaVersion: DECISION_SCHEMA_VERSION,
        id: decisionId(added.id, decidedAt, 'candidate'),
        targetId: added.id,
        decidedAt,
        status: 'candidate',
        reasonCode: null,
        detail: args.values.detail ?? 'Manually sourced candidate awaiting validation.',
        actor: args.values.actor,
        validationIds: [],
      });
    }
    await Promise.all([
      writeEntries(args.values.entries!, [...entries, ...addedEntries]),
      writeDecisions(args.values.decisions!, [...decisions, ...addedDecisions]),
    ]);
    console.log(JSON.stringify({ action, targetIds: addedEntries.map(({ id }) => id) }));
    return;
  }
  if (!args.values.id) throw new Error('--id is required');
  const index = entries.findIndex(({ id }) => id === args.values.id);
  if (index < 0) throw new Error(`unknown target: ${args.values.id}`);
  let entry = entries[index];

  if (action === 'update') {
    const latestDecision = [...decisions]
      .filter(({ targetId }) => targetId === entry.id)
      .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt) || b.id.localeCompare(a.id))[0];
    let invalidatesEligibility = false;
    if (args.values.url) {
      const url = canonicalizeUrl(args.values.url);
      invalidatesEligibility ||= url !== entry.url;
      entry = { ...entry, url, domain: registrableDomain(url) };
    }
    if (args.values.category) {
      assertKnownCategory(taxonomy, args.values.category);
      invalidatesEligibility ||= args.values.category !== entry.category;
      entry = { ...entry, category: args.values.category };
    }
    if (args.values.assertion) {
      const source = contentAssertionSourceSchema.parse(args.values['assertion-source']);
      invalidatesEligibility ||= entry.assertion?.value !== args.values.assertion || entry.assertion?.source !== source;
      entry = {
        ...entry,
        assertion: {
          type: 'contains-text',
          value: args.values.assertion,
          source,
        },
      };
    }
    if (args.values.note !== undefined) entry = { ...entry, note: args.values.note };
    entries[index] = { ...entry, schemaVersion: CORPUS_SCHEMA_VERSION };
    const additions: CorpusDecision[] = [];
    if (invalidatesEligibility && latestDecision?.status === 'eligible') {
      const decidedAt = args.values.at ?? new Date().toISOString();
      if (decidedAt <= latestDecision.decidedAt) {
        throw new Error(`--at must be later than the current eligibility decision (${latestDecision.decidedAt})`);
      }
      additions.push({
        schemaVersion: DECISION_SCHEMA_VERSION,
        id: decisionId(entry.id, decidedAt, 'candidate'),
        targetId: entry.id,
        decidedAt,
        status: 'candidate',
        reasonCode: null,
        detail: 'Target facts changed; fresh validation is required before eligibility.',
        actor: args.values.actor,
        validationIds: [],
      });
    }
    await Promise.all([
      writeEntries(args.values.entries!, entries),
      additions.length > 0 ? writeDecisions(args.values.decisions!, [...decisions, ...additions]) : Promise.resolve(),
    ]);
    console.log(JSON.stringify({ action, targetId: entry.id }));
    return;
  }

  const decidedAt = args.values.at ?? new Date().toISOString();
  let status: CorpusDecision['status'];
  let reasonCode: CorpusDecision['reasonCode'] = null;
  let validationId = args.values.validation;
  if (action === 'quarantine') {
    status = 'quarantined';
    reasonCode = quarantineReasonCodeSchema.parse(args.values.reason);
  } else {
    status = 'eligible';
    const latest = [...validations]
      .filter(({ targetId }) => targetId === entry.id)
      .sort((a, b) => b.result.checkedAt.localeCompare(a.result.checkedAt))[0];
    const validation = validationId ? validations.find(({ id }) => id === validationId) : latest;
    if (!validation) throw new Error(`${entry.id} has no validation to support eligibility`);
    validationId = validation.id;
    if (validation.targetId !== entry.id) throw new Error(`${validation.id} belongs to ${validation.targetId}`);
    if (validation.result.authenticationDetected || validation.result.paywallDetected) {
      throw new Error(`${entry.id} validation detected authentication or a paywall`);
    }
    if (!validation.result.observedCategories.includes(entry.category)) {
      throw new Error(`${entry.id} validation did not observe expected category ${entry.category}`);
    }
    if (!entry.assertion && args.values.assertion) {
      const source = contentAssertionSourceSchema.parse(args.values['assertion-source']);
      entry = {
        ...entry,
        assertion: {
          type: 'contains-text',
          value: args.values.assertion,
          source,
        },
      };
      entries[index] = entry;
    }
    if (!entry.assertion) throw new Error(`${entry.id} requires --assertion before eligibility`);
    const assertionProven =
      validation.result.assertionPresent === true ||
      validation.result.assertionCandidate?.value === entry.assertion.value;
    if (!assertionProven)
      throw new Error(`${entry.id} validation did not prove assertion ${JSON.stringify(entry.assertion.value)}`);
  }

  const decision = {
    schemaVersion: DECISION_SCHEMA_VERSION,
    id: decisionId(entry.id, decidedAt, status),
    targetId: entry.id,
    decidedAt,
    status,
    reasonCode,
    detail: args.values.detail ?? null,
    actor: args.values.actor,
    validationIds: validationId ? [validationId] : [],
  } satisfies CorpusDecision;
  await Promise.all([
    writeEntries(args.values.entries!, entries),
    writeDecisions(args.values.decisions!, [...decisions, decision]),
  ]);
  console.log(JSON.stringify({ action, targetId: entry.id, decisionId: decision.id, validationId }));
}

await main();
