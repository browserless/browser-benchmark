import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registrableDomain } from './canonical-url.js';
import { readDecisions, readEntries, readValidationEvents, writeDecisions } from './io.js';
import { DECISION_SCHEMA_VERSION, type CorpusDecision, type CorpusEntry, type ValidationEvent } from './schema.js';

function latestByTarget(events: ValidationEvent[]): Map<string, ValidationEvent> {
  const output = new Map<string, ValidationEvent>();
  for (const event of events) {
    const current = output.get(event.targetId);
    if (!current || current.result.checkedAt < event.result.checkedAt) output.set(event.targetId, event);
  }
  return output;
}

function decisionId(targetId: string, validationId: string, reasonCode: string): string {
  return `decision-${createHash('sha256').update(`${targetId}:${validationId}:${reasonCode}`).digest('hex').slice(0, 20)}`;
}

function safeDomain(url: string): string | null {
  try {
    return registrableDomain(url);
  } catch {
    return null;
  }
}

/** Decisions the automatic policy adds for each entry's latest validation; existing decisions are never rewritten. */
export function validationPolicyDecisions(
  entries: CorpusEntry[],
  decisions: CorpusDecision[],
  validations: ValidationEvent[],
): CorpusDecision[] {
  const latestValidation = latestByTarget(validations);
  const latestDecision = new Map<string, CorpusDecision>();
  for (const decision of decisions) {
    const current = latestDecision.get(decision.targetId);
    if (!current || current.decidedAt < decision.decidedAt) latestDecision.set(decision.targetId, decision);
  }
  const existingIds = new Set(decisions.map(({ id }) => id));
  const additions: CorpusDecision[] = [];

  for (const entry of entries) {
    const validation = latestValidation.get(entry.id);
    if (!validation) continue;
    const result = validation.result;
    // Events recorded before challengeCategories existed fall back to every observed category.
    const challengers = result.challengeCategories ?? result.observedCategories;
    let reasonCode: CorpusDecision['reasonCode'] = null;
    let detail: string | null = null;
    if (result.authenticationDetected) reasonCode = 'authentication-required';
    else if (result.paywallDetected) reasonCode = 'paywall-changed';
    else if (result.httpStatus === 404 || result.httpStatus === 410) reasonCode = 'dead-page';
    else if (result.finalUrl && safeDomain(result.finalUrl) !== entry.domain) reasonCode = 'redirect-drift';
    else if (
      // A block can come from the CDN in front of the site (a generic edge 403 still carries its header or cookie),
      // so only another vendor's own challenge page proves the category changed. Events recorded before
      // challengeCategories existed keep the rule they were judged by, so their decisions don't flip on a rerun.
      result.outcome === 'blocked' &&
      challengers.length > 0 &&
      !challengers.includes(entry.category) &&
      !result.observedCategories.includes(entry.category)
    ) {
      reasonCode = challengers.length > 1 ? 'ambiguous-classification' : 'category-changed';
      detail = `Expected ${entry.category}; ${result.challengeCategories ? 'challenged by' : 'observed'} ${challengers.join(', ')}`;
    } else if (
      latestDecision.get(entry.id)?.status === 'eligible' &&
      result.assertionPresent === false &&
      // A challenge or error body says nothing about whether the real page still carries the assertion.
      (result.outcome === 'reachable' || result.outcome === 'redirected')
    ) {
      reasonCode = 'stale-assertion';
    }
    const currentDecision = latestDecision.get(entry.id);
    if (!reasonCode) {
      if (currentDecision?.status === 'quarantined' && currentDecision.actor === 'validation-policy-v1') {
        const id = decisionId(entry.id, validation.id, 'candidate-restored');
        if (!existingIds.has(id)) {
          additions.push({
            schemaVersion: DECISION_SCHEMA_VERSION,
            id,
            targetId: entry.id,
            decidedAt: result.checkedAt,
            status: 'candidate',
            reasonCode: null,
            detail: 'Latest validation no longer matches the automatic quarantine condition.',
            actor: 'validation-policy-v1',
            validationIds: [validation.id],
          });
        }
      }
      continue;
    }
    const id = decisionId(entry.id, validation.id, reasonCode);
    if (existingIds.has(id)) continue;
    additions.push({
      schemaVersion: DECISION_SCHEMA_VERSION,
      id,
      targetId: entry.id,
      decidedAt: result.checkedAt,
      status: 'quarantined',
      reasonCode,
      detail,
      actor: 'validation-policy-v1',
      validationIds: [validation.id],
    });
  }
  return additions;
}

async function main(): Promise<void> {
  const entriesPath = 'benchmark/corpus/data/entries.ndjson';
  const decisionsPath = 'benchmark/corpus/state/decisions.ndjson';
  const eventsPath = 'benchmark/corpus/validation/events.ndjson';
  const [entries, decisions, validations] = await Promise.all([
    readEntries(entriesPath),
    readDecisions(decisionsPath),
    readValidationEvents(eventsPath),
  ]);
  const additions = validationPolicyDecisions(entries, decisions, validations);
  await writeDecisions(decisionsPath, [...decisions, ...additions]);
  const reasons: Record<string, number> = {};
  for (const { reasonCode } of additions) reasons[reasonCode ?? 'none'] = (reasons[reasonCode ?? 'none'] ?? 0) + 1;
  console.log(JSON.stringify({ quarantined: additions.length, reasons }, null, 2));
}

if (process.argv[1] && basename(fileURLToPath(import.meta.url)) === basename(process.argv[1])) await main();
