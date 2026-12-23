// Multi-page Track 1 scenario: pack baseline targets into sequential sessions and summarize those sessions.
import type { Stats, Track1Row } from '../../shared/results-schema.js';
import type { Target } from './targets.js';
import type { NavigationModel } from './types.js';

export const DEFAULT_PAGES_PER_SESSION = 4;
export const MIN_PAGES_PER_SESSION = 3;
export const MAX_PAGES_PER_SESSION = 5;

export type Track1Scenario = 'single-page' | 'multi-page';

export interface PageVisitResult {
  target: string;
  url: string;
  navigationMs: number;
  pageMs: number;
  failed: boolean;
  blocked: boolean;
  errorMessage?: string;
}

export interface MultiPageSessionResult {
  sessionReadyMs: number;
  fullRoundTripMs: number;
  amortizedRoundTripMs: number;
  pages: PageVisitResult[];
  failed: boolean;
  blocked: boolean;
  errorMessage?: string;
  browserVersion?: string;
  navigationModel: NavigationModel;
  proxyBytesTransferred?: number;
}

export interface MultiPageSummary {
  firstBatch: Track1Row['firstBatch'];
  sessionReady: Stats | null;
  navigation: Stats | null;
  fullRoundTrip: Stats | null;
  amortizedRoundTrip: Stats | null;
  navigationModel: NavigationModel;
  failureRate: number;
  blockedRate: number;
  bypassRate: number;
  sampleSize: number;
  browserVersion: string | undefined;
  allFailed: boolean;
  sampleErrorMessage: string | undefined;
  diagnosticErrors: NonNullable<Track1Row['diagnosticErrors']>;
  proxyBytesTransferred: number | null;
  pages: NonNullable<Track1Row['pages']>;
}

export function parsePagesPerSession(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PAGES_PER_SESSION;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < MIN_PAGES_PER_SESSION || parsed > MAX_PAGES_PER_SESSION) {
    throw new Error(
      `--pages-per-session must be an integer from ${MIN_PAGES_PER_SESSION} to ${MAX_PAGES_PER_SESSION}, got "${value}"`,
    );
  }
  return parsed;
}

export function parseScenarioSelection(value: string | undefined): Array<'single-page' | 'multi-page'> {
  if (value === undefined || value === 'single-page') return ['single-page'];
  if (value === 'multi-page') return ['multi-page'];
  if (value === 'both') return ['single-page', 'multi-page'];
  throw new Error(`--scenario must be "single-page", "multi-page", or "both", got "${value}"`);
}

/** Pack targets into sessions of 3 to 5 pages, keeping catalog order stable. */
export function chunkTargetsForSessions(targets: Target[], pagesPerSession: number): Target[][] {
  if (targets.length === 0) return [];
  if (targets.length < MIN_PAGES_PER_SESSION) {
    throw new Error(`A multi-page session needs at least ${MIN_PAGES_PER_SESSION} targets, got ${targets.length}`);
  }

  const chunks: Target[][] = [];
  for (let index = 0; index < targets.length; index += pagesPerSession) {
    chunks.push(targets.slice(index, index + pagesPerSession));
  }

  const last = chunks.at(-1);
  if (!last || last.length >= MIN_PAGES_PER_SESSION || chunks.length === 1) return chunks;

  const previous = chunks.at(-2)!;
  const combined = [...previous, ...last];
  chunks.splice(-2, 2);
  if (combined.length <= MAX_PAGES_PER_SESSION) {
    chunks.push(combined);
    return chunks;
  }

  const splitAt = Math.ceil(combined.length / 2);
  chunks.push(combined.slice(0, splitAt), combined.slice(splitAt));
  return chunks;
}

export function sequenceId(targets: Target[]): string {
  return `multi-page:${targets.map((target) => target.id).join('+')}`;
}

function computeStats(valuesMs: number[]): Stats | null {
  const n = valuesMs.length;
  if (n === 0) return null;
  const sorted = [...valuesMs].sort((a, b) => a - b);
  const mean = valuesMs.reduce((sum, value) => sum + value, 0) / n;
  const median = n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[(n - 1) / 2];
  const variance = valuesMs.reduce((sum, value) => sum + (value - mean) ** 2, 0) / n;
  return { meanMs: mean, medianMs: median, stdDevMs: Math.sqrt(variance), minMs: sorted[0], maxMs: sorted[n - 1] };
}

function pageReachedContent(page: PageVisitResult): boolean {
  return !page.failed && !page.blocked;
}

function sessionReachedAnyContent(result: MultiPageSessionResult): boolean {
  return result.pages.some(pageReachedContent);
}

export function summarizeMultiPage(results: MultiPageSessionResult[], concurrency: number): MultiPageSummary {
  const firstBatch = results.slice(0, concurrency);
  const steadyState = results.slice(concurrency);
  const sampleToCheck = steadyState.length > 0 ? steadyState : results;
  const completedSessions = (steadyState.length > 0 ? steadyState : results).filter(sessionReachedAnyContent);

  const pageVisits = sampleToCheck.flatMap((result) => result.pages);
  const n = pageVisits.length;
  const failedPages = pageVisits.filter((page) => page.failed);
  const blockedPages = pageVisits.filter((page) => !page.failed && page.blocked);
  const reachedPages = pageVisits.filter(pageReachedContent);
  const failureRate = n ? failedPages.length / n : 0;
  const blockedRate = n ? blockedPages.length / n : 0;
  const bypassRate = n ? reachedPages.length / n : 0;
  const allFailed = n > 0 && reachedPages.length === 0;
  const sampleErrorMessage = allFailed
    ? (failedPages[0]?.errorMessage ?? blockedPages[0]?.errorMessage ?? sampleToCheck[0]?.errorMessage)
    : undefined;

  const errors = new Map<string, NonNullable<Track1Row['diagnosticErrors']>[number]>();
  for (const page of pageVisits) {
    if (pageReachedContent(page)) continue;
    const kind = page.failed ? 'failed' : 'blocked';
    const errorMessage =
      page.errorMessage ?? (page.failed ? 'unspecified infrastructure failure' : 'expected content absent');
    const key = JSON.stringify([kind, errorMessage]);
    const previous = errors.get(key);
    errors.set(key, { kind, errorMessage, count: (previous?.count ?? 0) + 1 });
  }

  const successfulPageNavigations = completedSessions.flatMap((result) =>
    result.pages.filter(pageReachedContent).map((page) => page.navigationMs),
  );
  const costEligible = sampleToCheck.filter((result) => !result.failed);
  const proxyBytesValues = costEligible
    .map((result) => result.proxyBytesTransferred)
    .filter((value): value is number => value !== undefined);

  const targets = results[0]?.pages.map((page) => page.target) ?? [];
  const pages = targets.map((target) => {
    const visits = sampleToCheck.flatMap((result) => result.pages.filter((page) => page.target === target));
    const successful = visits.filter(pageReachedContent);
    const failed = visits.filter((page) => page.failed).length;
    const blocked = visits.filter((page) => !page.failed && page.blocked).length;
    const visitCount = visits.length;
    return {
      target,
      url: visits[0]?.url ?? results[0]?.pages.find((page) => page.target === target)?.url ?? '',
      navigation: computeStats(successful.map((page) => page.navigationMs)),
      page: computeStats(successful.map((page) => page.pageMs)),
      failureRate: visitCount ? failed / visitCount : 0,
      blockedRate: visitCount ? blocked / visitCount : 0,
      bypassRate: visitCount ? successful.length / visitCount : 0,
      sampleSize: visitCount,
    };
  });

  return {
    firstBatch: {
      isIsolatedColdStart: concurrency === 1,
      iterations: firstBatch.map((result) => ({
        sessionReadyMs: result.sessionReadyMs,
        navigationMs: result.pages[0]?.navigationMs ?? Number.NaN,
        fullRoundTripMs: result.fullRoundTripMs,
        failed: result.failed,
        blocked: result.blocked,
        errorMessage: result.errorMessage,
        pages: result.pages.map((page) => ({
          target: page.target,
          url: page.url,
          navigationMs: page.navigationMs,
          pageMs: page.pageMs,
          failed: page.failed,
          blocked: page.blocked,
          errorMessage: page.errorMessage,
        })),
      })),
    },
    navigationModel: results[0]?.navigationModel ?? 'client',
    sessionReady: computeStats(completedSessions.map((result) => result.sessionReadyMs)),
    navigation: computeStats(successfulPageNavigations),
    fullRoundTrip: computeStats(completedSessions.map((result) => result.fullRoundTripMs)),
    amortizedRoundTrip: computeStats(completedSessions.map((result) => result.amortizedRoundTripMs)),
    failureRate,
    blockedRate,
    bypassRate,
    sampleSize: sampleToCheck.length,
    browserVersion: completedSessions[0]?.browserVersion,
    allFailed,
    sampleErrorMessage,
    diagnosticErrors: [...errors.values()],
    proxyBytesTransferred: proxyBytesValues.length
      ? proxyBytesValues.reduce((sum, value) => sum + value, 0) / proxyBytesValues.length
      : null,
    pages,
  };
}
