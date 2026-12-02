import type { Summary } from './aggregate';

/** Region shown when the URL names none (or one without a run that month). */
export const DEFAULT_REGION = 'us-west';

/** A regional summary as inlined into the homepage: everything except the per-target rows. */
export type SummaryWithoutRows = Omit<Summary, 'rows'>;

/**
 * Public path of one month × region summary without its rows. Written by
 * scripts/build-public-data.ts; the homepage inlines the default view and
 * fetches others from here when the visitor switches month or region.
 * (Not /api/summaries/: older pages still open in a browser expect rows in
 * those files, and a 404 makes them show their load error instead of crashing.)
 */
export function summaryDataPath(versionId: string, region: string): string {
  return `/api/views/${versionId}-${region}.json`;
}

/**
 * Public path of one view's per-target rows (`SlimRow[]`). They are most of a
 * view's size and only the row detail and failure explorer need them, so the
 * homepage fetches them only when one of those is about to be used.
 */
export function rowsDataPath(versionId: string, region: string): string {
  return `/api/rows/${versionId}-${region}.json`;
}

export function withoutRows(summary: Summary): SummaryWithoutRows {
  const rest: Partial<Summary> = { ...summary };
  delete rest.rows;
  return rest as SummaryWithoutRows;
}
