import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { canonicalizeUrl, registrableDomain } from './canonical-url.js';
import {
  corpusDecisionSchema,
  corpusEntrySchema,
  materializedTargetSchema,
  validationEventSchema,
  type CorpusDecision,
  type CorpusEntry,
  type MaterializedTarget,
  type ValidationEvent,
} from './schema.js';
import { categoryMap, type Taxonomy } from './taxonomy.js';

export const CSV_COLUMNS = [
  'id',
  'url',
  'domain',
  'vendor',
  'mechanisms',
  'pageType',
  'industry',
  'containsText',
  'classificationConfidence',
  'status',
  'quarantineReason',
  'sourceId',
  'firstSeenAt',
  'lastVerifiedAt',
  'lastValidationId',
  'note',
] as const;

function canonicalJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJsonValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, canonicalJsonValue(child)]),
    );
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalJsonValue(value));
}

function normalizeEntry(entry: CorpusEntry): CorpusEntry {
  return corpusEntrySchema.parse({
    ...entry,
    url: canonicalizeUrl(entry.url),
    domain: entry.domain.toLowerCase(),
    mechanisms: [...new Set(entry.mechanisms)].sort(),
    classificationEvidence: [...entry.classificationEvidence].sort(
      (a, b) =>
        a.observedAt.localeCompare(b.observedAt) ||
        a.sourceId.localeCompare(b.sourceId) ||
        a.value.localeCompare(b.value),
    ),
    provenance: [...entry.provenance].sort(
      (a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt) || a.sourceId.localeCompare(b.sourceId),
    ),
  });
}

export function serializeEntries(entries: CorpusEntry[]): string {
  const normalized = entries.map(normalizeEntry).sort((a, b) => a.id.localeCompare(b.id));
  return `${normalized.map((entry) => canonicalJson(entry)).join('\n')}\n`;
}

/** The order decisions are stored in, so anything hashed from them matches what a later read sees. */
export function sortDecisions(decisions: CorpusDecision[]): CorpusDecision[] {
  return [...decisions].sort((a, b) => a.decidedAt.localeCompare(b.decidedAt) || a.id.localeCompare(b.id));
}

/** The order validation events are stored in, so anything hashed from them matches what a later read sees. */
export function sortValidationEvents(events: ValidationEvent[]): ValidationEvent[] {
  return [...events].sort((a, b) => a.result.checkedAt.localeCompare(b.result.checkedAt) || a.id.localeCompare(b.id));
}

export function serializeDecisions(decisions: CorpusDecision[]): string {
  const normalized = sortDecisions(decisions.map((decision) => corpusDecisionSchema.parse(decision)));
  return `${normalized.map((decision) => canonicalJson(decision)).join('\n')}\n`;
}

export function serializeValidationEvents(events: ValidationEvent[]): string {
  const normalized = sortValidationEvents(events.map((event) => validationEventSchema.parse(event)));
  return `${normalized.map((event) => canonicalJson(event)).join('\n')}\n`;
}

function parseNdjson<T>(content: string, label: string, parse: (value: unknown) => T): T[] {
  return content
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line, index) => {
      try {
        return parse(JSON.parse(line));
      } catch (error) {
        throw new Error(`Invalid ${label} row ${index + 1}: ${String(error)}`, { cause: error });
      }
    });
}

export function parseEntries(content: string): CorpusEntry[] {
  return parseNdjson(content, 'corpus entry', (value) => corpusEntrySchema.parse(value));
}

export function parseDecisions(content: string): CorpusDecision[] {
  return parseNdjson(content, 'corpus decision', (value) => corpusDecisionSchema.parse(value));
}

export function parseValidationEvents(content: string): ValidationEvent[] {
  return parseNdjson(content, 'validation event', (value) => validationEventSchema.parse(value));
}

export async function readEntries(path: string): Promise<CorpusEntry[]> {
  return parseEntries(await readFile(path, 'utf8'));
}

export async function readDecisions(path: string): Promise<CorpusDecision[]> {
  return parseDecisions(await readFile(path, 'utf8'));
}

export async function readValidationEvents(path: string): Promise<ValidationEvent[]> {
  return parseValidationEvents(await readFile(path, 'utf8'));
}

export async function atomicWrite(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  await writeFile(temporary, content);
  await rename(temporary, path);
}

export async function writeEntries(path: string, entries: CorpusEntry[]): Promise<void> {
  await atomicWrite(path, serializeEntries(entries));
}

export async function writeDecisions(path: string, decisions: CorpusDecision[]): Promise<void> {
  await atomicWrite(path, serializeDecisions(decisions));
}

export async function writeValidationEvents(path: string, events: ValidationEvent[]): Promise<void> {
  await atomicWrite(path, serializeValidationEvents(events));
}

export function corpusHash(entries: CorpusEntry[]): string {
  return createHash('sha256').update(serializeEntries(entries)).digest('hex');
}

export function objectHash(value: unknown): string {
  return createHash('sha256')
    .update(`${canonicalJson(value)}\n`)
    .digest('hex');
}

export function materializeCorpus(
  entries: CorpusEntry[],
  decisions: CorpusDecision[],
  validations: ValidationEvent[],
): MaterializedTarget[] {
  const decisionsByTarget = new Map<string, CorpusDecision[]>();
  const validationsByTarget = new Map<string, ValidationEvent[]>();
  for (const decision of decisions) {
    const rows = decisionsByTarget.get(decision.targetId) ?? [];
    rows.push(decision);
    decisionsByTarget.set(decision.targetId, rows);
  }
  for (const validation of validations) {
    const rows = validationsByTarget.get(validation.targetId) ?? [];
    rows.push(validation);
    validationsByTarget.set(validation.targetId, rows);
  }

  return entries
    .map((entry) => {
      const latestDecision = [...(decisionsByTarget.get(entry.id) ?? [])].sort(
        (a, b) => b.decidedAt.localeCompare(a.decidedAt) || b.id.localeCompare(a.id),
      )[0];
      const latestValidation = [...(validationsByTarget.get(entry.id) ?? [])].sort(
        (a, b) => b.result.checkedAt.localeCompare(a.result.checkedAt) || b.id.localeCompare(a.id),
      )[0];
      const provenance = [...entry.provenance].sort((a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt));
      return materializedTargetSchema.parse({
        schemaVersion: 2,
        id: entry.id,
        url: entry.url,
        domain: entry.domain,
        vendor: entry.category,
        mechanisms: entry.mechanisms,
        pageType: entry.pageType,
        industry: entry.industry,
        containsText: entry.assertion?.value ?? null,
        classificationConfidence: entry.classificationConfidence,
        status: latestDecision?.status ?? 'candidate',
        quarantineReason: latestDecision?.reasonCode ?? null,
        sourceId: provenance[0].sourceId,
        firstSeenAt: provenance[0].firstSeenAt,
        lastVerifiedAt: latestValidation?.result.checkedAt ?? null,
        lastValidationId: latestValidation?.id ?? null,
        note: entry.note,
      });
    })
    .sort((a, b) => a.vendor.localeCompare(b.vendor) || a.id.localeCompare(b.id));
}

export function serializeMaterialized(entries: MaterializedTarget[]): string {
  return `${[...entries]
    .sort((a, b) => a.vendor.localeCompare(b.vendor) || a.id.localeCompare(b.id))
    .map((entry) => canonicalJson(materializedTargetSchema.parse(entry)))
    .join('\n')}\n`;
}

export function parseCorpus(content: string): MaterializedTarget[] {
  return parseNdjson(content, 'materialized corpus', (value) => materializedTargetSchema.parse(value));
}

export async function readCorpus(path: string): Promise<MaterializedTarget[]> {
  return parseCorpus(await readFile(path, 'utf8'));
}

function csvCell(value: unknown): string {
  const stringValue = value == null ? '' : Array.isArray(value) ? value.join('|') : String(value);
  return /[",\n\r]/.test(stringValue) ? `"${stringValue.replaceAll('"', '""')}"` : stringValue;
}

export function corpusCsv(entries: MaterializedTarget[]): string {
  const rows = entries.map((entry) =>
    CSV_COLUMNS.map((column) => csvCell((entry as unknown as Record<string, unknown>)[column])).join(','),
  );
  return `${CSV_COLUMNS.join(',')}\n${rows.join('\n')}\n`;
}

export interface CorpusAuditOptions {
  minimumEligible?: number;
  enforceCategoryMinimums?: boolean;
  requireFreshValidation?: boolean;
  now?: Date;
}

export function assertCorpusInvariants(
  entries: CorpusEntry[],
  decisions: CorpusDecision[],
  validations: ValidationEvent[],
  taxonomy: Taxonomy,
  options: CorpusAuditOptions = {},
): MaterializedTarget[] {
  const categories = categoryMap(taxonomy);
  const ids = new Set<string>();
  const urls = new Set<string>();
  const domainCategoryCounts = new Map<string, number>();

  for (const entry of entries) {
    if (ids.has(entry.id)) throw new Error(`Duplicate target id: ${entry.id}`);
    ids.add(entry.id);
    const category = categories.get(entry.category);
    if (!category) throw new Error(`${entry.id}: unknown category ${entry.category}`);
    const canonical = canonicalizeUrl(entry.url);
    if (entry.url !== canonical) throw new Error(`${entry.id}: URL is not canonical (${canonical})`);
    if (urls.has(canonical)) throw new Error(`Duplicate canonical URL: ${canonical}`);
    urls.add(canonical);
    if (registrableDomain(entry.url) !== entry.domain) throw new Error(`${entry.id}: incorrect registrable domain`);
    const key = `${entry.category}:${entry.domain}`;
    const count = (domainCategoryCounts.get(key) ?? 0) + 1;
    domainCategoryCounts.set(key, count);
    if (count > category.maximumUrlsPerDomain) {
      throw new Error(
        `${entry.category}/${entry.domain} exceeds maximumUrlsPerDomain=${category.maximumUrlsPerDomain}`,
      );
    }
  }

  for (const decision of decisions) {
    if (!ids.has(decision.targetId))
      throw new Error(`Decision ${decision.id} references unknown target ${decision.targetId}`);
  }
  const validationIds = new Set<string>();
  for (const validation of validations) {
    if (validationIds.has(validation.id)) throw new Error(`Duplicate validation id: ${validation.id}`);
    validationIds.add(validation.id);
    if (!ids.has(validation.targetId)) {
      throw new Error(`Validation ${validation.id} references unknown target ${validation.targetId}`);
    }
  }
  const validationsById = new Map(validations.map((validation) => [validation.id, validation]));
  for (const decision of decisions) {
    for (const validationId of decision.validationIds) {
      if (!validationIds.has(validationId))
        throw new Error(`Decision ${decision.id} references unknown ${validationId}`);
      const validation = validationsById.get(validationId)!;
      if (validation.targetId !== decision.targetId) {
        throw new Error(
          `Decision ${decision.id} references ${validationId} for different target ${validation.targetId}`,
        );
      }
    }
  }

  const materialized = materializeCorpus(entries, decisions, validations);
  const eligible = materialized.filter(({ status }) => status === 'eligible');
  const decisionsByTarget = new Map<string, CorpusDecision>();
  for (const decision of decisions) {
    const current = decisionsByTarget.get(decision.targetId);
    if (
      !current ||
      current.decidedAt < decision.decidedAt ||
      (current.decidedAt === decision.decidedAt && current.id < decision.id)
    ) {
      decisionsByTarget.set(decision.targetId, decision);
    }
  }
  if (options.minimumEligible !== undefined && eligible.length < options.minimumEligible) {
    throw new Error(`Corpus has ${eligible.length} eligible targets; expected at least ${options.minimumEligible}`);
  }
  for (const target of eligible) {
    if (!target.containsText) throw new Error(`${target.id}: eligible target has no real-content assertion`);
    if (!target.lastValidationId || !target.lastVerifiedAt)
      throw new Error(`${target.id}: eligible target has no validation`);
    const decision = decisionsByTarget.get(target.id)!;
    if (decision.validationIds.length === 0)
      throw new Error(`${target.id}: eligibility decision has no validation evidence`);
    const supporting = decision.validationIds.map((id) => validationsById.get(id)!);
    const categoryProven = supporting.some(
      ({ result }) =>
        result.observedCategories.includes(target.vendor) &&
        !result.authenticationDetected &&
        !result.paywallDetected &&
        ['reachable', 'redirected', 'blocked'].includes(result.outcome),
    );
    const assertionProven = supporting.some(
      ({ result }) =>
        !result.authenticationDetected &&
        !result.paywallDetected &&
        ['reachable', 'redirected'].includes(result.outcome) &&
        (result.assertionPresent === true || result.assertionCandidate?.value === target.containsText),
    );
    if (!categoryProven || !assertionProven) {
      throw new Error(`${target.id}: eligibility evidence does not prove category and real-content assertion`);
    }
    if (options.requireFreshValidation) {
      const category = categories.get(target.vendor)!;
      const ageMs = (options.now ?? new Date()).getTime() - new Date(target.lastVerifiedAt).getTime();
      if (ageMs > category.validationTtlDays * 86_400_000) throw new Error(`${target.id}: validation is stale`);
    }
  }
  if (options.enforceCategoryMinimums ?? true) {
    for (const category of taxonomy.categories.filter(({ active }) => active)) {
      const count = eligible.filter(({ vendor }) => vendor === category.id).length;
      if (count < category.minimumEligible) {
        throw new Error(`${category.id} has ${count} eligible targets; ${category.minimumEligible} are required`);
      }
    }
  }
  return materialized;
}
