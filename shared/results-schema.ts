import { z } from 'zod';

const finite = z.number().finite();
const nonnegative = finite.nonnegative();
const rate = finite.min(0).max(1);
const nullablePersistedNumber = finite.nullable();
const timestamp = z.iso.datetime({ offset: true });
const category = z.enum(['autonomous-hosted']);
export const TASK_SHAPES = ['read', 'form', 'search-filter', 'transactional', 'artifact'] as const;
export const taskShapeSchema = z.enum(TASK_SHAPES);
const artifactType = z.enum(['png', 'jpeg', 'pdf']);

export const taskSchema = z
  .object({
    id: z.string().min(1),
    description: z.string().min(1),
    startingUrl: z.url(),
    groundTruth: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).optional(),
    dynamicGroundTruth: z.literal('hn-top-story').optional(),
    antibot: z.string().optional(),
    shape: taskShapeSchema,
    expectedArtifact: artifactType.optional(),
  })
  .strict()
  .superRefine((task, ctx) => {
    if (task.groundTruth !== undefined && task.dynamicGroundTruth !== undefined) {
      ctx.addIssue({ code: 'custom', message: 'groundTruth and dynamicGroundTruth are mutually exclusive' });
    }
    if (task.shape === 'artifact' && task.expectedArtifact === undefined) {
      ctx.addIssue({ code: 'custom', path: ['expectedArtifact'], message: 'artifact tasks require expectedArtifact' });
    }
    if (task.shape !== 'artifact' && task.expectedArtifact !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['expectedArtifact'],
        message: 'expectedArtifact is only valid for artifact tasks',
      });
    }
    if (task.shape !== 'artifact' && task.groundTruth === undefined && task.dynamicGroundTruth === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'non-artifact benchmark tasks require independent static or dynamic ground truth',
      });
    }
  });

export const taskResultSchema = z.object({
  success: z.boolean(),
  executionTimeS: nonnegative,
  stepsTaken: z.number().int().nonnegative().optional(),
  errorType: z.enum(['timeout', 'bot-blocked', 'agent-error', 'none']),
  errorMessage: z.string().optional(),
  sessionRecordingUrl: z.url().optional(),
  providerRunId: z.string().min(1).optional(),
  finalUrl: z.url().optional(),
  output: z.string().optional(),
  llmInputTokens: z.number().int().nonnegative().optional(),
  llmOutputTokens: z.number().int().nonnegative().optional(),
  llmCacheCreationInputTokens: z.number().int().nonnegative().optional(),
  llmCacheReadInputTokens: z.number().int().nonnegative().optional(),
  browserSessionCostUsd: nonnegative.optional(),
  agentStepCostUsd: nonnegative.optional(),
  // The provider's whole charge for the task, model included: reported by its API (Browser Use, Firecrawl), or
  // computed from published rates where one meter already covers the model (Browserless bills browser time only).
  providerTotalCostUsd: nonnegative.optional(),
  // Credits the provider's API reported for the task, before conversion to USD (Firecrawl).
  providerCreditsUsed: nonnegative.optional(),
  artifactBytesDetected: z.array(artifactType).optional(),
});

export const statsSchema = z
  .object({ meanMs: finite, medianMs: finite, stdDevMs: finite, minMs: finite, maxMs: finite })
  .strict();
export const pageVisitSchema = z
  .object({
    target: z.string().min(1),
    url: z.string().min(1),
    navigationMs: nullablePersistedNumber,
    pageMs: nullablePersistedNumber,
    failed: z.boolean(),
    blocked: z.boolean(),
    errorMessage: z.string().nullish(),
  })
  .strict();
export const iterationSchema = z
  .object({
    sessionReadyMs: nullablePersistedNumber,
    navigationMs: nullablePersistedNumber,
    fullRoundTripMs: nullablePersistedNumber,
    failed: z.boolean(),
    blocked: z.boolean(),
    errorMessage: z.string().nullish(),
    pages: z.array(pageVisitSchema).min(1).optional(),
  })
  .strict();
export const pageSummarySchema = z
  .object({
    target: z.string().min(1),
    url: z.string().min(1),
    navigation: statsSchema.nullable(),
    page: statsSchema.nullable(),
    failureRate: finite,
    blockedRate: finite,
    bypassRate: finite,
    sampleSize: z.number().int().nonnegative(),
  })
  .strict();
export const costSchema = z
  .object({ costPerSessionUsd: nonnegative, costPer1000SessionsUsd: nonnegative, costAt10MinSessionUsd: nonnegative })
  .strict();

export const track1RowSchema = z
  .object({
    provider: z.string().min(1),
    stealthTier: z.enum(['none', 'full']),
    region: z.string().min(1),
    providerRegion: z.string().min(1).optional(),
    browserlessWsEndpoint: z.string().optional(),
    concurrency: z.union([z.literal(1), z.literal(5)]),
    targetSet: z.enum(['baseline', 'protected']),
    target: z.string().min(1),
    url: z.string().min(1),
    antibot: z.string().optional(),
    firstBatch: z.object({ isIsolatedColdStart: z.boolean(), iterations: z.array(iterationSchema).min(1) }).strict(),
    sessionReady: statsSchema.nullable(),
    navigation: statsSchema.nullable(),
    fullRoundTrip: statsSchema.nullable(),
    amortizedRoundTrip: statsSchema.nullable().optional(),
    scenario: z.enum(['single-page', 'multi-page']).optional(),
    pagesPerSession: z.number().int().min(3).max(5).optional(),
    pageTargets: z.array(z.string().min(1)).min(3).max(5).optional(),
    pages: z.array(pageSummarySchema).min(3).max(5).optional(),
    navigationModel: z.enum(['client', 'provider']),
    failureRate: finite,
    blockedRate: finite,
    bypassRate: finite,
    sampleSize: z.number().int().nonnegative(),
    browserVersion: z.string().nullish(),
    allFailed: z.boolean(),
    sampleErrorMessage: z.string().nullish(),
    diagnosticErrors: z
      .array(
        z
          .object({
            kind: z.enum(['failed', 'blocked']),
            errorMessage: z.string(),
            count: z.number().int().positive(),
          })
          .strict(),
      )
      .optional(),
    proxyBytesTransferred: nullablePersistedNumber.optional(),
    captchaSolveRate: nullablePersistedNumber.optional(),
    cost: costSchema.nullable(),
    proxyGbMeasured: z.boolean(),
    captchaSolvesMeasured: z.boolean(),
  })
  .strict();

const track2Base = z.object({ harness: z.string().min(1), category });
export const trialRowSchema = track2Base
  .extend({
    aggregate: z.literal('trial'),
    task: z.string().min(1),
    trial: z.number().int().nonnegative(),
    judgeError: z.string().optional(),
    resolvedDynamicGroundTruth: z.string().min(1).optional(),
    llmInferenceCostUsd: nonnegative.optional(),
    totalTaskCostUsd: nonnegative.optional(),
  })
  .extend(taskResultSchema.shape)
  .strict();
export const taskAggregateRowSchema = track2Base
  .extend({
    aggregate: z.literal('task'),
    task: z.string().min(1),
    trials: z.number().int().nonnegative(),
    successRate: rate.nullish(),
    judgeErrorRate: rate,
    avgExecutionTimeS: finite.nullish(),
  })
  .strict();
export const harnessAggregateRowSchema = track2Base
  .extend({
    aggregate: z.literal('harness'),
    trialsPerTask: z.number().int().positive(),
    taskCount: z.number().int().nonnegative(),
    successRate: rate.nullish(),
    judgeErrorRate: rate,
    avgExecutionTimeS: finite.nullish(),
    p95ExecutionTimeS: finite.nullish(),
    timeoutRate: rate.nullish(),
    costCoverageRate: rate,
    avgLlmInferenceCostUsd: finite.nullish(),
    avgTotalTaskCostUsd: finite.nullish(),
    costPerSuccessfulTaskUsd: finite.nullish(),
    costEfficiency: finite.nullish(),
  })
  .strict();
export const shapeRowSchema = track2Base
  .extend({
    aggregate: z.literal('shape'),
    shape: taskShapeSchema,
    trials: z.number().int().nonnegative(),
    successRate: rate.nullish(),
    judgeErrorRate: rate,
  })
  .strict();
export const track2RowSchema = z.discriminatedUnion('aggregate', [
  trialRowSchema,
  taskAggregateRowSchema,
  harnessAggregateRowSchema,
  shapeRowSchema,
]);

const commonMetadata = z.object({
  type: z.literal('run_metadata'),
  timestamp,
  gitSha: z.string().min(1).nullable(),
  gitDirty: z.boolean().nullable(),
  gitDirtyScope: z.literal('source-and-inputs-v1').optional(),
  provenanceReview: z
    .object({
      id: z.literal('october-38648250398-snapshot-only'),
      codeDirty: z.literal(false),
      rawSha256: z.string().regex(/^[a-f0-9]{64}$/),
      explanation: z.string().min(1),
    })
    .strict()
    .optional(),
  nodeVersion: z.string().min(1),
  region: z.string().min(1),
  browserlessWsEndpoint: z.string().optional(),
  publicRedactionSchemaVersion: z.number().int().positive().optional(),
});
const targetSnapshotMetadataSchema = z
  .object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    seed: z.string().min(1),
    snapshotHash: z.string().regex(/^[a-f0-9]{64}$/),
    corpusVersion: z.string().regex(/^[a-f0-9]{64}$/),
    taxonomyHash: z.string().regex(/^[a-f0-9]{64}$/),
    samplerVersion: z.number().int().positive(),
    perCategory: z.number().int().min(3).max(5),
    categoryCounts: z.record(z.string().min(1), z.number().int().min(3).max(5)),
    targetIds: z.array(z.string().min(1)).min(1),
  })
  .strict();
export const track1MetadataSchema = commonMetadata
  .extend({
    track: z.literal('track1'),
    providerRegions: z.record(z.string(), z.string().min(1)).optional(),
    targetSetSchemaVersions: z.record(z.string(), z.number().int()),
    targetSetOverride: z.unknown().nullable(),
    pricingSchemaVersion: z.number().int(),
    pricingLastUpdated: z.string(),
    sampleSize: z.number().int().positive(),
    scenario: z.enum(['single-page', 'multi-page', 'both']).optional(),
    pagesPerSession: z.number().int().min(3).max(5).optional(),
    targetSnapshot: targetSnapshotMetadataSchema.optional(),
    anchorRerunReview: z
      .object({
        id: z.literal('october-anchor-39502235016'),
        sourceSha: z.literal('74b8b33cc132f0caf4ba8f4ae6d487362aee4589'),
        snapshotHash: z.string().regex(/^[a-f0-9]{64}$/),
        rawSha256: z.string().regex(/^[a-f0-9]{64}$/),
        sanitizedSha256: z.string().regex(/^[a-f0-9]{64}$/),
        nonAnchorRowsSha256: z.string().regex(/^[a-f0-9]{64}$/),
        correctedAssertionTargetIds: z.array(z.string()),
      })
      .strict()
      .optional(),
    consolidatedRelease: z
      .object({
        version: z.literal(1),
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        sourceFilesLocation: z.literal('private-backup'),
        sourceFiles: z
          .array(
            z
              .object({
                track: z.string(),
                filename: z.string(),
                timestamp,
                gitSha: z.string().nullable(),
                sha256: z.string().regex(/^[a-f0-9]{64}$/),
              })
              .strict(),
          )
          .min(1),
        rowsSha256: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .strict()
      .optional(),
    targetedRecoveryReview: z
      .object({
        id: z.literal('october-38948939988-targeted'),
        originalSnapshotHash: z.string(),
        correctedSnapshotHash: z.string(),
        changedAssertionTargetIds: z.array(z.string()),
        excludedAccountFailureProviders: z.array(z.string()),
        latestMeasurementAt: timestamp,
        explanation: z.string(),
      })
      .strict()
      .optional(),
    measurementSources: z
      .array(
        z
          .object({
            filename: z.string(),
            timestamp,
            gitSha: z.string().nullable(),
            gitDirty: z.boolean().nullable(),
            reviewedSnapshotOnly: z.boolean(),
            providers: z.array(z.string()),
            targetIds: z.array(z.string()).optional(),
          })
          .strict(),
      )
      .optional(),
  })
  .passthrough();
export const track2MetadataSchema = commonMetadata
  .extend({
    track: z.literal('track2'),
    taskSetSchemaVersion: z.number().int().positive(),
    trialsPerTask: z.number().int().positive(),
    selectedHarnesses: z.array(z.string().min(1)),
    tasks: z.array(taskSchema),
    runId: z.string().min(1).optional(),
    taskShard: z
      .object({
        index: z.number().int().nonnegative(),
        count: z.number().int().positive(),
        selectedTaskIds: z.array(z.string().min(1)),
      })
      .optional(),
  })
  .passthrough();
export const runMetadataSchema = z.discriminatedUnion('track', [track1MetadataSchema, track2MetadataSchema]);

export const manifestEntrySchema = z
  .object({
    track: z.enum(['track1', 'track2']),
    filename: z.string().regex(/^[^/\\]+\.jsonl$/),
    timestamp,
    gitSha: z.string().min(1).nullable(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const manifestSchema = z.array(manifestEntrySchema);

export type Task = z.infer<typeof taskSchema>;
export type TaskResult = z.infer<typeof taskResultSchema>;
export type Track1Row = z.infer<typeof track1RowSchema>;
export type TrialRow = z.infer<typeof trialRowSchema>;
export type HarnessAggregateRow = z.infer<typeof harnessAggregateRowSchema>;
export type Track2Row = z.infer<typeof track2RowSchema>;
export type RunMetadata = z.infer<typeof runMetadataSchema>;
export type Track1Metadata = z.infer<typeof track1MetadataSchema>;
export type Track2Metadata = z.infer<typeof track2MetadataSchema>;
export type ManifestEntry = z.infer<typeof manifestEntrySchema>;
export type Stats = z.infer<typeof statsSchema>;
export type Cost = z.infer<typeof costSchema>;
export type ResultRow = Track1Row;
export interface RunFile {
  meta: Track1Metadata;
  rows: Track1Row[];
  fileName: string;
}
export interface Track2RunFile {
  meta: Track2Metadata;
  rows: Track2Row[];
  fileName: string;
}

export function parsePersistedRun(fileName: string, content: string) {
  const lines = content.split('\n').filter((line) => line.trim());
  if (lines.length < 2) throw new Error(`${fileName}: expected a metadata line and at least one result row`);
  const values = lines.map((line, index) => {
    try {
      return JSON.parse(line) as unknown;
    } catch {
      throw new Error(`${fileName}:${index + 1}: invalid JSON`);
    }
  });
  const parsedMetadata = runMetadataSchema.safeParse(values[0]);
  if (!parsedMetadata.success) {
    throw new Error(`${fileName}:1: invalid run_metadata: ${z.prettifyError(parsedMetadata.error)}`);
  }
  const metadata = parsedMetadata.data;
  const schema = metadata.track === 'track1' ? track1RowSchema : track2RowSchema;
  const rows = values.slice(1).map((value, index) => {
    const parsed = schema.safeParse(value);
    if (!parsed.success)
      throw new Error(`${fileName}:${index + 2}: result row failed validation: ${z.prettifyError(parsed.error)}`);
    return parsed.data;
  });
  return { metadata, rows };
}
