import { createHash } from 'node:crypto';
import {
  materializeCorpus,
  readDecisions,
  readEntries,
  readValidationEvents,
  writeDecisions,
  writeEntries,
} from './io.js';
import { DECISION_SCHEMA_VERSION, type CorpusDecision, type ValidationEvent } from './schema.js';

const UNSUITABLE_ASSERTION =
  /access denied|captcha|just a moment|robot|blocked|browser (?:is )?not supported|enable javascript|cookies? (?:are|required)|page not found|error occurred|service unavailable|temporarily unavailable|request rejected/i;

function isStableAssertion(value: string): boolean {
  return (
    value.length >= 12 &&
    value.length <= 180 &&
    value.trim().split(/\s+/).length >= 2 &&
    !UNSUITABLE_ASSERTION.test(value) &&
    !/&[a-z]+;/i.test(value)
  );
}

function latestByTarget(events: ValidationEvent[]): Map<string, ValidationEvent> {
  const output = new Map<string, ValidationEvent>();
  for (const event of events) {
    const current = output.get(event.targetId);
    if (!current || current.result.checkedAt < event.result.checkedAt) output.set(event.targetId, event);
  }
  return output;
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
  const latestValidation = latestByTarget(validations);
  const materializedById = new Map(
    materializeCorpus(entries, decisions, validations).map((target) => [target.id, target]),
  );
  const latestDecision = new Map<string, CorpusDecision>();
  for (const decision of decisions) {
    const current = latestDecision.get(decision.targetId);
    if (!current || current.decidedAt < decision.decidedAt) latestDecision.set(decision.targetId, decision);
  }
  const existingDecisionIds = new Set(decisions.map(({ id }) => id));
  const additions: CorpusDecision[] = [];
  let promoted = 0;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (materializedById.get(entry.id)?.status !== 'candidate') continue;
    const validation = latestValidation.get(entry.id);
    const assertion = validation?.result.assertionCandidate;
    if (
      !validation ||
      !assertion ||
      !isStableAssertion(assertion.value) ||
      !validation.result.observedCategories.includes(entry.category) ||
      validation.result.authenticationDetected ||
      validation.result.paywallDetected ||
      !['reachable', 'redirected'].includes(validation.result.outcome)
    ) {
      continue;
    }
    const id = `decision-${createHash('sha256')
      .update(`${entry.id}:${validation.id}:automatic-eligibility-v3`)
      .digest('hex')
      .slice(0, 20)}`;
    if (existingDecisionIds.has(id)) continue;
    entries[index] = {
      ...entry,
      assertion,
      classificationConfidence:
        entry.classificationConfidence === 'source-reported' ? 'medium' : entry.classificationConfidence,
    };
    additions.push({
      schemaVersion: DECISION_SCHEMA_VERSION,
      id,
      targetId: entry.id,
      decidedAt: new Date(
        Math.max(
          new Date(validation.result.checkedAt).getTime(),
          new Date(latestDecision.get(entry.id)?.decidedAt ?? validation.result.checkedAt).getTime(),
        ) + 1,
      ).toISOString(),
      status: 'eligible',
      reasonCode: null,
      detail: 'Automated eligibility: stable real-content assertion and expected category independently observed.',
      actor: 'eligibility-policy-v3',
      validationIds: [validation.id],
    });
    promoted += 1;
  }
  await Promise.all([writeEntries(entriesPath, entries), writeDecisions(decisionsPath, [...decisions, ...additions])]);
  const categories: Record<string, number> = {};
  for (const decision of additions) {
    const category = entries.find(({ id }) => id === decision.targetId)!.category;
    categories[category] = (categories[category] ?? 0) + 1;
  }
  console.log(JSON.stringify({ promoted, categories }, null, 2));
}

await main();
