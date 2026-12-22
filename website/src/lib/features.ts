import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Product features and lineups per provider, shown in each provider page's Features section and on the
 * compare pages. One committed JSON file; values are never hardcoded in pages. Every status other than
 * `unknown` cites a source and the date it was checked, so a fact can be traced and rechecked. A feature
 * a provider has no entry for renders as Unknown, never as No. Build-only: never import into client code.
 */
export const FEATURES_FILE = path.resolve('website/data/features.json');

export const FEATURE_STATUSES = ['yes', 'no', 'limited', 'unknown'] as const;
export type FeatureStatus = (typeof FEATURE_STATUSES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const slug = z.string().regex(/^[a-z0-9_]+$/);

const featureValueSchema = z
  .object({
    status: z.enum(FEATURE_STATUSES),
    /** One short line shown under the status, such as the plan that unlocks the feature. */
    detail: z.string().min(1).max(160).optional(),
    source: z.string().url().optional(),
    checked: isoDate.optional(),
    /** What is still missing for an `unknown` entry; kept in the data, never shown on the site. */
    todo: z.string().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status !== 'unknown' && (!value.source || !value.checked)) {
      ctx.addIssue({ code: 'custom', message: `a "${value.status}" status needs a source and a checked date` });
    }
  });

const productSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1).max(200),
  source: z.string().url(),
});

export const featuresFileSchema = z
  .object({
    schema_version: z.literal(1),
    areas: z
      .array(
        z.object({
          id: slug,
          label: z.string().min(1),
          features: z
            .array(
              z.object({
                id: slug,
                label: z.string().min(1),
                description: z.string().min(1),
                children: z.array(z.object({ id: slug, label: z.string().min(1) })).optional(),
              }),
            )
            .min(1),
        }),
      )
      .min(1),
    providers: z.record(
      z.string(),
      z.object({ products: z.array(productSchema), features: z.record(z.string(), featureValueSchema) }),
    ),
  })
  .superRefine((file, ctx) => {
    const ids = file.areas.flatMap((area) =>
      area.features.flatMap((feature) => [feature.id, ...(feature.children?.map((c) => c.id) ?? [])]),
    );
    const known = new Set(ids);
    if (known.size !== ids.length) ctx.addIssue({ code: 'custom', message: 'feature ids must be unique' });
    for (const [provider, entry] of Object.entries(file.providers)) {
      for (const id of Object.keys(entry.features)) {
        if (!known.has(id)) ctx.addIssue({ code: 'custom', message: `${provider} has unknown feature "${id}"` });
      }
    }
  });

export type FeaturesFile = z.infer<typeof featuresFileSchema>;
export type FeatureArea = FeaturesFile['areas'][number];
export type FeatureDefinition = FeatureArea['features'][number];
export type SubFeature = NonNullable<FeatureDefinition['children']>[number];
export type Product = z.infer<typeof productSchema>;

export interface FeatureCell {
  status: FeatureStatus;
  detail: string | null;
  source: string | null;
  checked: string | null;
}

export function parseFeatures(content: unknown): FeaturesFile {
  return featuresFileSchema.parse(content);
}

export function loadFeatures(file: string = FEATURES_FILE): FeaturesFile {
  return parseFeatures(JSON.parse(fs.readFileSync(file, 'utf8')));
}

/** A provider's entry for one feature; a missing entry is Unknown. */
export function featureCell(data: FeaturesFile, provider: string, featureId: string): FeatureCell {
  const value = data.providers[provider]?.features[featureId];
  if (!value) return { status: 'unknown', detail: null, source: null, checked: null };
  return {
    status: value.status,
    detail: value.detail ?? null,
    source: value.source ?? null,
    checked: value.checked ?? null,
  };
}

export function providerProducts(data: FeaturesFile, provider: string): Product[] {
  return data.providers[provider]?.products ?? [];
}

export function featureStatusLabel(status: FeatureStatus): string {
  switch (status) {
    case 'yes':
      return 'Yes';
    case 'no':
      return 'No';
    case 'limited':
      return 'Limited';
    case 'unknown':
      return 'Unknown';
  }
}

/**
 * How many rows of the feature table have a sourced (non-Unknown) entry for a provider. Counts the rows a
 * reader sees: a feature with sub-features shows no status of its own, so each sub-feature counts as one
 * row and the parent's entry is never counted. Mixed or partly known sub-features each count on their own.
 */
export function featureCoverage(data: FeaturesFile, provider: string): { known: number; total: number } {
  const ids = data.areas.flatMap((area) =>
    area.features.flatMap((feature) => (feature.children?.length ? feature.children.map((c) => c.id) : [feature.id])),
  );
  return {
    known: ids.filter((id) => featureCell(data, provider, id).status !== 'unknown').length,
    total: ids.length,
  };
}

export function findFeature(data: FeaturesFile, featureId: string): FeatureDefinition | undefined {
  return data.areas.flatMap((area) => area.features).find((feature) => feature.id === featureId);
}
