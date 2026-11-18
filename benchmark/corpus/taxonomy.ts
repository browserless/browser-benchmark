import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { blockMechanismSchema } from './schema.js';

export const categoryIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

export const taxonomyCategorySchema = z.object({
  id: categoryIdSchema,
  active: z.boolean(),
  label: z.string().min(1),
  classificationPriority: z.number().int().min(0),
  minimumEligible: z.number().int().min(1),
  targetEligible: z.number().int().min(1),
  candidateBuffer: z.number().int().min(1),
  maximumUrlsPerDomain: z.number().int().min(1),
  validationTtlDays: z.number().int().min(1),
  sourceAliases: z.array(z.string().min(1)),
  defaultMechanisms: z.array(blockMechanismSchema).min(1),
  detection: z.object({
    headerNames: z.array(z.string()),
    headerValues: z.array(z.string()),
    cookieNames: z.array(z.string()),
    bodyText: z.array(z.string()),
    hostSuffixes: z.array(z.string()),
  }),
});

export const taxonomySchema = z
  .object({
    schemaVersion: z.literal(1),
    categories: z.array(taxonomyCategorySchema).min(1),
  })
  .superRefine((taxonomy, ctx) => {
    const ids = new Set<string>();
    const aliases = new Set<string>();
    for (const [index, category] of taxonomy.categories.entries()) {
      if (ids.has(category.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['categories', index, 'id'],
          message: `duplicate category ${category.id}`,
        });
      }
      ids.add(category.id);
      if (category.candidateBuffer < category.targetEligible) {
        ctx.addIssue({
          code: 'custom',
          path: ['categories', index, 'candidateBuffer'],
          message: 'candidateBuffer must be at least targetEligible',
        });
      }
      for (const alias of category.sourceAliases) {
        if (aliases.has(alias)) {
          ctx.addIssue({
            code: 'custom',
            path: ['categories', index, 'sourceAliases'],
            message: `duplicate source alias ${alias}`,
          });
        }
        aliases.add(alias);
      }
    }
  });

export type Taxonomy = z.infer<typeof taxonomySchema>;
export type TaxonomyCategory = z.infer<typeof taxonomyCategorySchema>;

export const DEFAULT_TAXONOMY_PATH = fileURLToPath(new URL('./taxonomy.json', import.meta.url));

export async function loadTaxonomy(path = DEFAULT_TAXONOMY_PATH): Promise<Taxonomy> {
  return taxonomySchema.parse(JSON.parse(await readFile(path, 'utf8')));
}

export function loadTaxonomySync(path = DEFAULT_TAXONOMY_PATH): Taxonomy {
  return taxonomySchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

export function activeCategories(taxonomy: Taxonomy): TaxonomyCategory[] {
  return taxonomy.categories.filter(({ active }) => active);
}

export function categoryMap(taxonomy: Taxonomy): Map<string, TaxonomyCategory> {
  return new Map(taxonomy.categories.map((category) => [category.id, category]));
}

export function assertKnownCategory(taxonomy: Taxonomy, id: string): TaxonomyCategory {
  const category = categoryMap(taxonomy).get(id);
  if (!category) throw new Error(`Unknown corpus category: ${id}`);
  return category;
}

export function categoryForSourceAliases(taxonomy: Taxonomy, aliases: Iterable<string>): string | null {
  const observed = new Set(aliases);
  for (const category of [...taxonomy.categories].sort((a, b) => a.classificationPriority - b.classificationPriority)) {
    if (category.sourceAliases.some((alias) => observed.has(alias))) return category.id;
  }
  return null;
}
