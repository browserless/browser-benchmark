import type { Summary } from './aggregate';

/** Region shown when the URL names none (or one without a run that month). */
export const DEFAULT_REGION = 'us-west';

/** A regional summary as inlined into the homepage: everything except the per-target rows. */
export type SummaryWithoutRows = Omit<Summary, 'rows'>;

/**
 * Public path of one month × region summary, rows included. Written by
 * scripts/build-public-data.ts so the homepage HTML only has to carry the
 * default view; other views and the row-level detail are fetched on demand.
 */
export function summaryDataPath(versionId: string, region: string): string {
  return `/api/summaries/${versionId}-${region}.json`;
}

export function withoutRows(summary: Summary): SummaryWithoutRows {
  const rest: Partial<Summary> = { ...summary };
  delete rest.rows;
  return rest as SummaryWithoutRows;
}
