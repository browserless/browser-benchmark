import { z } from 'zod';

export const CORPUS_SCHEMA_VERSION = 2;
export const DECISION_SCHEMA_VERSION = 1;
export const VALIDATION_SCHEMA_VERSION = 2;
export const SNAPSHOT_SCHEMA_VERSION = 3;
export const SAMPLER_VERSION = 3;

export const categoryIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

export const blockMechanismSchema = z.enum([
  'access-control',
  'bot-management',
  'browser-fingerprint',
  'captcha',
  'closed-vm',
  'custom',
  'rate-limit',
  'waf',
]);

export const pageTypeSchema = z.enum(['homepage', 'article', 'event', 'listing', 'product', 'search', 'other']);
export const corpusStatusSchema = z.enum(['candidate', 'eligible', 'quarantined']);
export const confidenceSchema = z.enum(['source-reported', 'high', 'medium', 'low']);
export const quarantineReasonCodeSchema = z.enum([
  'authentication-required',
  'category-changed',
  'dead-page',
  'manual-review',
  'paywall-changed',
  'redirect-drift',
  'stale-assertion',
  'unsafe-content',
  'ambiguous-classification',
  'other',
]);

export const contentAssertionSourceSchema = z.enum(['curated', 'document-title', 'heading', 'structured-data']);

export const contentAssertionSchema = z.object({
  type: z.literal('contains-text'),
  value: z.string().min(1),
  source: contentAssertionSourceSchema,
});

export const classificationEvidenceSchema = z.object({
  type: z.enum(['source-report', 'header', 'cookie-name', 'body-signature', 'hostname', 'manual']),
  value: z.string().min(1),
  sourceId: z.string().min(1),
  observedAt: z.iso.datetime(),
});

export const provenanceSchema = z.object({
  sourceId: z.string().min(1),
  sourceRecordId: z.string().min(1),
  firstSeenAt: z.iso.datetime(),
});

/** Static target facts. Eligibility and validation live in separate append-only logs. */
export const corpusEntrySchema = z.object({
  schemaVersion: z.literal(CORPUS_SCHEMA_VERSION),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  url: z.url(),
  domain: z.string().min(1),
  category: categoryIdSchema,
  mechanisms: z.array(blockMechanismSchema).min(1),
  pageType: pageTypeSchema,
  industry: z.string().nullable(),
  assertion: contentAssertionSchema.nullable(),
  classificationConfidence: confidenceSchema,
  classificationEvidence: z.array(classificationEvidenceSchema).min(1),
  provenance: z.array(provenanceSchema).min(1),
  note: z.string().nullable(),
});

export const corpusDecisionSchema = z
  .object({
    schemaVersion: z.literal(DECISION_SCHEMA_VERSION),
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    targetId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    decidedAt: z.iso.datetime(),
    status: corpusStatusSchema,
    reasonCode: quarantineReasonCodeSchema.nullable(),
    detail: z.string().nullable(),
    actor: z.string().min(1),
    validationIds: z.array(z.string()).default([]),
  })
  .superRefine((decision, ctx) => {
    if (decision.status === 'quarantined' && !decision.reasonCode) {
      ctx.addIssue({ code: 'custom', path: ['reasonCode'], message: 'quarantine decisions require a reasonCode' });
    }
    if (decision.status !== 'quarantined' && decision.reasonCode) {
      ctx.addIssue({ code: 'custom', path: ['reasonCode'], message: 'only quarantine decisions have a reasonCode' });
    }
  });

export const validationResultSchema = z.object({
  checkedAt: z.iso.datetime(),
  finalUrl: z.url().nullable(),
  redirectChain: z.array(z.url()),
  httpStatus: z.number().int().min(0).max(599).nullable(),
  observedCategories: z.array(categoryIdSchema),
  /**
   * Categories whose own challenge or block page the response was. Optional so events recorded before
   * provider-neutral-http-v3 keep their stored bytes (and the corpus version); absent means it was not recorded.
   */
  challengeCategories: z.array(categoryIdSchema).optional(),
  assertionPresent: z.boolean().nullable(),
  authenticationDetected: z.boolean(),
  paywallDetected: z.boolean(),
  assertionCandidate: contentAssertionSchema.nullable(),
  outcome: z.enum(['reachable', 'blocked', 'unreachable', 'redirected', 'error']),
  error: z.string().nullable(),
  bodySha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
});

export const validationEventSchema = z.object({
  schemaVersion: z.literal(VALIDATION_SCHEMA_VERSION),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  targetId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  validatorVersion: z.string().min(1),
  result: validationResultSchema,
});

/** Generated compatibility row consumed by the sampler and review tooling. */
export const materializedTargetSchema = z.object({
  schemaVersion: z.literal(CORPUS_SCHEMA_VERSION),
  id: z.string(),
  url: z.url(),
  domain: z.string(),
  vendor: categoryIdSchema,
  mechanisms: z.array(blockMechanismSchema),
  pageType: pageTypeSchema,
  industry: z.string().nullable(),
  containsText: z.string().nullable(),
  classificationConfidence: confidenceSchema,
  status: corpusStatusSchema,
  quarantineReason: quarantineReasonCodeSchema.nullable(),
  sourceId: z.string(),
  firstSeenAt: z.iso.datetime(),
  lastVerifiedAt: z.iso.datetime().nullable(),
  lastValidationId: z.string().nullable(),
  note: z.string().nullable(),
});

export const monthlySnapshotSchema = z.object({
  schemaVersion: z.literal(SNAPSHOT_SCHEMA_VERSION),
  samplerVersion: z.literal(SAMPLER_VERSION),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  seed: z.string().min(1),
  snapshotHash: z.string().regex(/^[a-f0-9]{64}$/),
  corpusVersion: z.string().regex(/^[a-f0-9]{64}$/),
  taxonomyHash: z.string().regex(/^[a-f0-9]{64}$/),
  generatedAt: z.iso.datetime(),
  perCategory: z.number().int().min(3).max(5),
  categoryCounts: z.record(categoryIdSchema, z.number().int().min(3).max(5)),
  targets: z.array(
    z.object({
      id: z.string(),
      url: z.url(),
      domain: z.string(),
      category: categoryIdSchema,
      mechanisms: z.array(blockMechanismSchema),
      containsText: z.string(),
      validationId: z.string(),
    }),
  ),
});

export type CategoryId = z.infer<typeof categoryIdSchema>;
export type StealthVendor = CategoryId;
export type BlockMechanism = z.infer<typeof blockMechanismSchema>;
export type ContentAssertion = z.infer<typeof contentAssertionSchema>;
export type QuarantineReasonCode = z.infer<typeof quarantineReasonCodeSchema>;
export type CorpusEntry = z.infer<typeof corpusEntrySchema>;
export type CorpusDecision = z.infer<typeof corpusDecisionSchema>;
export type ValidationResult = z.infer<typeof validationResultSchema>;
export type ValidationEvent = z.infer<typeof validationEventSchema>;
export type MaterializedTarget = z.infer<typeof materializedTargetSchema>;
export type MonthlySnapshot = z.infer<typeof monthlySnapshotSchema>;
