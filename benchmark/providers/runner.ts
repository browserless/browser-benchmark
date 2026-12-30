// Track 1 timing utilities: one iteration's timers, batch statistics, and cost-per-session/1000/10-min.
import puppeteer, { type Browser } from 'puppeteer-core';
import type { NavigationModel, Provider, StealthTier } from './types.js';
import type { Target } from './targets.js';
import type { Stats, Track1Row } from '../../shared/results-schema.js';
import { hasDocumentContent, RENDERED_DOCUMENT_SCRIPT } from './content.js';
import { retryOnRateLimit } from './_shared.js';
import type { MultiPageSessionResult, PageVisitResult } from './multi-page.js';

export interface IterationResult {
  sessionReadyMs: number;
  // Wall-clock of the one goto() call, to domcontentloaded, for every provider. Bypass work that happens
  // after that (provider-side solvers, browserless's explicit solve) falls in the content window instead.
  navigationMs: number;
  fullRoundTripMs: number;
  failed: boolean;
  // containsText absent after navigation resolved — a soft bot-block (HTTP 200 + challenge page), distinct
  // from `failed`. Kept out of timing stats: a challenge page loads fast, so folding it in would make a
  // fully-blocked provider look fastest.
  blocked: boolean;
  errorMessage?: string;
  browserVersion?: string;
  navigationModel: NavigationModel;
  // Sum of CDP Network.loadingFinished encodedDataLength from session-ready through content check — real
  // billable proxy bandwidth on `full`-tier, used directly in pricing.json's per-GB rate.
  // undefined (never 0) when there's no CDP session to measure from — only browserless's full-stealth
  // BQL/BAP transport.
  proxyBytesTransferred?: number;
  // Whether a CAPTCHA solve actually happened — only set where the provider's API exposes it directly
  // (today: browserless's page.solve()); undefined, not false, for everyone else.
  captchaSolved?: boolean;
}

// Per-tier deadlines, identical for every provider in a tier. Exceeding the navigation deadline is a
// failure, not something to recover from. The content window is how long after domcontentloaded to wait
// for expected text before calling the iteration blocked; any challenge solving a provider does — on its
// side or through an explicit API call — must fit inside it. `full` gets more of both because protected
// targets run through residential proxies and challenge solvers.
export const STEALTH_DEADLINES = {
  none: { navigationMs: 30_000, contentMs: 30_000 },
  full: { navigationMs: 60_000, contentMs: 120_000 },
} as const satisfies Record<StealthTier, { navigationMs: number; contentMs: number }>;
// waitForContent's default window when a caller doesn't pass one.
export const CONTENT_TIMEOUT_MS = STEALTH_DEADLINES.none.contentMs;
const CONTENT_POLL_INTERVAL_MS = 500;
// Bounds a single rendered-content evaluation, not the whole poll — one slow CDP call could blow
// past the content window and still count toward fullRoundTripMs.
export const CONTENT_CALL_TIMEOUT_MS = 10_000;
// Bounds browser.close()/teardown — without it, a session slow to acknowledge disconnect could hang the
// whole run, not just one row.
export const CLEANUP_TIMEOUT_MS = 15_000;
// Bounds every CDP call puppeteer-core makes internally (default is 180s, which a real slow-proxy run
// nearly hit). Kept above the longest navigation deadline so a shorter protocolTimeout can't cut off
// page.goto() first.
export const PROTOCOL_TIMEOUT_MS = 90_000;

export class TimeoutError extends Error {}

// Races `promise` against a timer, rejecting with TimeoutError; timer is always cleared so it can't leak
// a live setTimeout.
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function hasContent(html: string, containsText: string): boolean {
  return hasDocumentContent(html, containsText);
}

/** Target-side throttling and server errors are infrastructure failures, not evidence of an antibot block. */
export function isInfrastructureHttpStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function compactDiagnosticValue(value: string, maxLength = 240): string {
  const compact = value.replace(/\s+/gu, ' ').trim();
  return compact.length > maxLength ? `${compact.slice(0, maxLength - 1)}…` : compact;
}

export async function navigationDiagnostic(
  page: { url: () => string | Promise<string>; title: () => Promise<string> },
  status: number | undefined,
  knownFinalUrl?: string,
): Promise<string> {
  let finalUrl = knownFinalUrl ? compactDiagnosticValue(knownFinalUrl) : '';
  if (!finalUrl) {
    try {
      finalUrl = compactDiagnosticValue(
        await withTimeout(
          Promise.resolve(page.url()),
          CONTENT_CALL_TIMEOUT_MS,
          `page URL exceeded ${CONTENT_CALL_TIMEOUT_MS}ms`,
        ),
      );
    } catch {
      // A missing diagnostic is preferable to changing the navigation outcome.
    }
  }
  let title = '';
  try {
    title = compactDiagnosticValue(
      await withTimeout(page.title(), CONTENT_CALL_TIMEOUT_MS, `page title exceeded ${CONTENT_CALL_TIMEOUT_MS}ms`),
    );
  } catch {
    // Diagnostics must never turn an already-classified navigation outcome into a different failure.
  }
  return [
    `HTTP ${status ?? 'status unavailable'}`,
    finalUrl ? `final URL ${finalUrl}` : null,
    title ? `title "${title}"` : null,
  ]
    .filter(Boolean)
    .join(', ');
}

// Minimal surface of puppeteer's Page needed here, so this is testable without a live browser.
export interface ContentSource {
  evaluate: (script: string) => Promise<unknown>;
}

// Thrown by Puppeteer when a challenge page or unblock flow re-navigates mid-poll — transient, not proof
// the target is unreachable; treating it as `failed` would misreport a real bypass as a crash.
const TRANSIENT_NAVIGATION_ERRORS = [
  'Execution context was destroyed',
  'Cannot find context with specified id',
  'Attempted to use detached Frame',
];

function isTransientNavigationError(err: unknown): boolean {
  return err instanceof Error && TRANSIENT_NAVIGATION_ERRORS.some((message) => err.message.includes(message));
}

export async function waitForContent(
  page: ContentSource,
  containsText: string,
  opts: {
    timeoutMs?: number;
    pollIntervalMs?: number;
    callTimeoutMs?: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<boolean> {
  const timeoutMs = opts.timeoutMs ?? CONTENT_TIMEOUT_MS;
  const pollIntervalMs = opts.pollIntervalMs ?? CONTENT_POLL_INTERVAL_MS;
  const callTimeoutMs = opts.callTimeoutMs ?? CONTENT_CALL_TIMEOUT_MS;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const deadline = now() + timeoutMs;
  for (;;) {
    try {
      const html = await withTimeout(
        page.evaluate(RENDERED_DOCUMENT_SCRIPT),
        callTimeoutMs,
        `content evaluation exceeded ${callTimeoutMs}ms`,
      );
      if (typeof html !== 'string') throw new Error('Content evaluation returned a non-string result');
      if (hasContent(html, containsText)) return true;
    } catch (err) {
      // Timeout and transient nav errors both just mean this attempt got no usable content — let the next
      // poll or deadline decide, not a false failure.
      if (!(err instanceof TimeoutError) && !isTransientNavigationError(err)) throw err;
    }
    if (now() >= deadline) return false;
    await sleep(pollIntervalMs);
  }
}

export async function runSingleIteration(
  provider: Provider,
  opts: { stealth: StealthTier; target: Target },
): Promise<IterationResult> {
  const fullRoundTripStart = Date.now();
  let sessionReadyMs = NaN;
  let navigationMs = NaN;
  let browserVersion: string | undefined;
  let proxyBytesTransferred: number | undefined;
  let failed = false;
  let blocked = false;
  let errorMessage: string | undefined;
  let session: Awaited<ReturnType<Provider['setup']>> | undefined;
  let browser: Browser | undefined;

  try {
    // Every provider gets the same rate-limit retry on session creation and on connect — the step where
    // providers without a session API (browserless) see their 429s. Retry waits count toward
    // sessionReadyMs: a rate-limited session really does take that long to get.
    const sessionReadyStart = Date.now();
    session = await retryOnRateLimit(() => provider.setup({ stealth: opts.stealth, target: opts.target }));
    const browserWSEndpoint = session.browserWSEndpoint;
    browser = await retryOnRateLimit(() =>
      puppeteer.connect({
        browserWSEndpoint,
        protocolTimeout: PROTOCOL_TIMEOUT_MS,
        // No viewport emulation: each provider's browser keeps the window size it chose. Puppeteer's default
        // 800x600 override leaves the page smaller than its window, a mismatch providers document as detectable.
        defaultViewport: null,
      }),
    );
    browserVersion = await browser.version();

    // The session's own first tab, as every provider's connect example uses; a fresh blank tab looks less like
    // a person's browser. A new tab only when the session opened none.
    const [existingPage] = await browser.pages();
    const page = existingPage ?? (await browser.newPage());
    sessionReadyMs = Date.now() - sessionReadyStart - (session.setupOverheadMs ?? 0);

    // Attached after sessionReadyMs is captured and before navigation starts, so it sees every byte the
    // goto/content-poll transfers without counting its own setup cost.
    // A failure here leaves proxyBytesTransferred undefined (unmeasured, not 0) rather than aborting the iteration.
    try {
      const cdpSession = await page.createCDPSession();
      await cdpSession.send('Network.enable');
      proxyBytesTransferred = 0;
      cdpSession.on('Network.loadingFinished', (event) => {
        proxyBytesTransferred = (proxyBytesTransferred ?? 0) + event.encodedDataLength;
      });
    } catch (err) {
      console.error(
        `${provider.name}: failed to attach CDP network listener:`,
        err instanceof Error ? err.message : err,
      );
    }

    // Times to domcontentloaded, not `load` — on protected targets, proxied background beacons/lazy media
    // keep `load` pending for minutes, misreporting real successes as failures.
    // The containsText check below, not goto resolving, decides whether real content was reached.
    const deadlines = STEALTH_DEADLINES[opts.stealth];
    const navigationStart = Date.now();
    const response = await page.goto(opts.target.url, {
      waitUntil: 'domcontentloaded',
      timeout: deadlines.navigationMs,
    });
    navigationMs = Date.now() - navigationStart;
    const status = response?.status();

    // A target-side throttle or server error is an infrastructure failure. Treating its small error document as
    // a content block hides the real cause and wastes the whole content window polling text that cannot appear.
    if (status !== undefined && isInfrastructureHttpStatus(status)) {
      failed = true;
      errorMessage = `target navigation returned ${await navigationDiagnostic(page, status)}`;
    } else if (!(await waitForContent(page, opts.target.containsText, { timeoutMs: deadlines.contentMs }))) {
      // Polled, not checked once — domcontentloaded fires before client-rendered content is necessarily in the DOM.
      blocked = true;
      errorMessage =
        `expected content absent after ${deadlines.contentMs}ms: "${opts.target.containsText}"` +
        ` (${await navigationDiagnostic(page, status)})`;
    }

    // browser.close() closes its pages in finally; cleanup errors are not measurement failures.
  } catch (err) {
    failed = true;
    // ws's ErrorEvent (thrown by puppeteer.connect on a rejected WS upgrade) isn't `instanceof Error` but
    // has a `.message` — without this fallback it stringifies to "[object Object]".
    if (err instanceof Error) errorMessage = err.message;
    else if (err && typeof err === 'object' && 'message' in err)
      errorMessage = String((err as { message: unknown }).message);
    else errorMessage = String(err);
  } finally {
    // Runs on any failure path so a failed goto doesn't leak the CDP connection/vendor session; each
    // cleanup call is itself bounded so a slow disconnect can't hang the whole run.
    if (browser) {
      try {
        await withTimeout(browser.close(), CLEANUP_TIMEOUT_MS, `browser.close() exceeded ${CLEANUP_TIMEOUT_MS}ms`);
      } catch (err) {
        console.error(`${provider.name}: failed to close CDP connection:`, err instanceof Error ? err.message : err);
      }
    }
    if (provider.teardown && session) {
      const { teardown } = provider;
      const toTearDown = session;
      try {
        // Retried like creation: an un-retried 429 here leaves the session billing until the provider's own timeout.
        await retryOnRateLimit(() =>
          withTimeout(teardown(toTearDown), CLEANUP_TIMEOUT_MS, `teardown exceeded ${CLEANUP_TIMEOUT_MS}ms`),
        );
      } catch (err) {
        console.error(`${provider.name}: failed to tear down session:`, err instanceof Error ? err.message : err);
      }
    }
  }

  return {
    sessionReadyMs,
    navigationMs,
    fullRoundTripMs: Date.now() - fullRoundTripStart - (session?.setupOverheadMs ?? 0),
    failed,
    blocked,
    errorMessage,
    browserVersion,
    navigationModel: 'client',
    proxyBytesTransferred,
  };
}

function caughtErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message);
  return String(err);
}

async function visitOpenPage(
  page: Awaited<ReturnType<Browser['newPage']>>,
  target: Target,
  stealth: StealthTier,
): Promise<PageVisitResult> {
  const pageStart = Date.now();
  let navigationMs = Number.NaN;
  try {
    const deadlines = STEALTH_DEADLINES[stealth];
    const navigationStart = Date.now();
    const response = await page.goto(target.url, {
      waitUntil: 'domcontentloaded',
      timeout: deadlines.navigationMs,
    });
    navigationMs = Date.now() - navigationStart;
    const status = response?.status();
    if (status !== undefined && isInfrastructureHttpStatus(status)) {
      return {
        target: target.id,
        url: target.url,
        navigationMs,
        pageMs: Date.now() - pageStart,
        failed: true,
        blocked: false,
        errorMessage: `target navigation returned ${await navigationDiagnostic(page, status)}`,
      };
    }
    if (!(await waitForContent(page, target.containsText, { timeoutMs: deadlines.contentMs }))) {
      return {
        target: target.id,
        url: target.url,
        navigationMs,
        pageMs: Date.now() - pageStart,
        failed: false,
        blocked: true,
        errorMessage:
          `expected content absent after ${deadlines.contentMs}ms: "${target.containsText}"` +
          ` (${await navigationDiagnostic(page, status)})`,
      };
    }
    return {
      target: target.id,
      url: target.url,
      navigationMs,
      pageMs: Date.now() - pageStart,
      failed: false,
      blocked: false,
    };
  } catch (err) {
    return {
      target: target.id,
      url: target.url,
      navigationMs,
      pageMs: Date.now() - pageStart,
      failed: true,
      blocked: false,
      errorMessage: caughtErrorMessage(err),
    };
  }
}

/** Open one session, visit each target in order on the same tab, then tear the session down. */
export async function runMultiPageSession(
  provider: Provider,
  opts: { stealth: StealthTier; targets: Target[] },
): Promise<MultiPageSessionResult> {
  if (opts.targets.length === 0) throw new Error('runMultiPageSession requires at least one target');

  const fullRoundTripStart = Date.now();
  let sessionReadyMs = Number.NaN;
  let browserVersion: string | undefined;
  let proxyBytesTransferred: number | undefined;
  let session: Awaited<ReturnType<Provider['setup']>> | undefined;
  let browser: Browser | undefined;
  let pages: PageVisitResult[] = [];
  let failed = false;
  let errorMessage: string | undefined;

  try {
    const sessionReadyStart = Date.now();
    session = await retryOnRateLimit(() => provider.setup({ stealth: opts.stealth, target: opts.targets[0] }));
    browser = await retryOnRateLimit(() =>
      puppeteer.connect({
        browserWSEndpoint: session!.browserWSEndpoint,
        protocolTimeout: PROTOCOL_TIMEOUT_MS,
        defaultViewport: null,
      }),
    );
    browserVersion = await browser.version();
    const [existingPage] = await browser.pages();
    const page = existingPage ?? (await browser.newPage());
    sessionReadyMs = Date.now() - sessionReadyStart - (session.setupOverheadMs ?? 0);

    try {
      const cdpSession = await page.createCDPSession();
      await cdpSession.send('Network.enable');
      proxyBytesTransferred = 0;
      cdpSession.on('Network.loadingFinished', (event) => {
        proxyBytesTransferred = (proxyBytesTransferred ?? 0) + event.encodedDataLength;
      });
    } catch (err) {
      console.error(
        `${provider.name}: failed to attach CDP network listener:`,
        err instanceof Error ? err.message : err,
      );
    }

    for (const target of opts.targets) {
      pages.push(await visitOpenPage(page, target, opts.stealth));
    }
  } catch (err) {
    failed = true;
    errorMessage = caughtErrorMessage(err);
    pages = opts.targets.map((target) => ({
      target: target.id,
      url: target.url,
      navigationMs: Number.NaN,
      pageMs: Number.NaN,
      failed: true,
      blocked: false,
      errorMessage,
    }));
  } finally {
    if (browser) {
      try {
        await withTimeout(browser.close(), CLEANUP_TIMEOUT_MS, `browser.close() exceeded ${CLEANUP_TIMEOUT_MS}ms`);
      } catch (err) {
        console.error(`${provider.name}: failed to close CDP connection:`, err instanceof Error ? err.message : err);
      }
    }
    if (provider.teardown && session) {
      const { teardown } = provider;
      const toTearDown = session;
      try {
        await retryOnRateLimit(() =>
          withTimeout(teardown(toTearDown), CLEANUP_TIMEOUT_MS, `teardown exceeded ${CLEANUP_TIMEOUT_MS}ms`),
        );
      } catch (err) {
        console.error(`${provider.name}: failed to tear down session:`, err instanceof Error ? err.message : err);
      }
    }
  }

  const reached = pages.filter((page) => !page.failed && !page.blocked).length;
  const blocked = !failed && reached === 0 && pages.some((page) => page.blocked);
  const fullRoundTripMs = Date.now() - fullRoundTripStart - (session?.setupOverheadMs ?? 0);
  return {
    sessionReadyMs,
    fullRoundTripMs,
    amortizedRoundTripMs: reached > 0 ? fullRoundTripMs / reached : fullRoundTripMs,
    pages,
    failed,
    blocked,
    errorMessage: errorMessage ?? pages.find((page) => page.failed || page.blocked)?.errorMessage,
    browserVersion,
    navigationModel: 'client',
    proxyBytesTransferred,
  };
}

function computeStats(valuesMs: number[]): Stats | null {
  const n = valuesMs.length;
  if (n === 0) return null;
  const sorted = [...valuesMs].sort((a, b) => a - b);
  const mean = valuesMs.reduce((sum, v) => sum + v, 0) / n;
  const median = n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[(n - 1) / 2];
  const variance = valuesMs.reduce((sum, v) => sum + (v - mean) ** 2, 0) / n;
  return { meanMs: mean, medianMs: median, stdDevMs: Math.sqrt(variance), minMs: sorted[0], maxMs: sorted[n - 1] };
}

export interface Summary {
  firstBatch: {
    isIsolatedColdStart: boolean;
    iterations: Array<{
      sessionReadyMs: number;
      navigationMs: number;
      fullRoundTripMs: number;
      failed: boolean;
      blocked: boolean;
      errorMessage?: string;
    }>;
  };
  sessionReady: Stats | null;
  navigation: Stats | null;
  fullRoundTrip: Stats | null;
  // Qualifies sessionReady/navigation: a 'provider' row's navigation figure is self-reported and excludes
  // the client's network path, so it's not comparable across models. fullRoundTrip is unaffected — it's
  // measured independently start-to-finish either way.
  // Uniform across a cell (a property of the stealth flow, not of one iteration).
  navigationModel: NavigationModel;
  failureRate: number;
  blockedRate: number;
  bypassRate: number;
  sampleSize: number;
  browserVersion: string | undefined;
  allFailed: boolean;
  sampleErrorMessage: string | undefined;
  diagnosticErrors: NonNullable<Track1Row['diagnosticErrors']>;
  // Mean over cost-eligible iterations (not `completed` — a blocked iteration still transferred billable
  // bytes). null, not 0, when nothing in that set has a measurement.
  proxyBytesTransferred: number | null;
  // Fraction of the cost-eligible set with captchaSolved === true; null, not 0, when no iteration reported the signal.
  captchaSolveRate: number | null;
}

// True when a set of rows spans both navigation models, so navigation/fullRoundTrip can't be compared
// without qualification.
export function spansMultipleNavigationModels(models: NavigationModel[]): boolean {
  return new Set(models).size > 1;
}

export function summarize(results: IterationResult[], concurrency: number): Summary {
  const firstBatch = results.slice(0, concurrency);
  const steadyState = results.slice(concurrency);
  // Timing stats exclude blocked iterations — a fast challenge-page load would flatter the
  // least-successful provider.
  const completed = steadyState.filter((r) => !r.failed && !r.blocked);

  // Falls back to the full result set when steadyState is empty (n <= concurrency) so a smoke-test failure isn't invisible.
  const sampleToCheck = steadyState.length > 0 ? steadyState : results;
  const failedToCheck = sampleToCheck.filter((r) => r.failed);
  const blockedToCheck = sampleToCheck.filter((r) => !r.failed && r.blocked);
  const reachedContent = sampleToCheck.filter((r) => !r.failed && !r.blocked);
  const n = sampleToCheck.length;
  const failureRate = n ? failedToCheck.length / n : 0;
  const blockedRate = n ? blockedToCheck.length / n : 0;
  // Headline stealth number — fraction reaching real content, so a provider can't score by erroring out
  // or being served a challenge page.
  const bypassRate = n ? reachedContent.length / n : 0;
  const allFailed = n > 0 && reachedContent.length === 0;
  const sampleErrorMessage = allFailed
    ? (failedToCheck[0]?.errorMessage ?? blockedToCheck[0]?.errorMessage)
    : undefined;
  // Retain every distinct scored error, including mixed-success cells. Warmups are kept separately.
  const errors = new Map<string, NonNullable<Track1Row['diagnosticErrors']>[number]>();
  for (const result of sampleToCheck) {
    if (!result.failed && !result.blocked) continue;
    const kind = result.failed ? 'failed' : 'blocked';
    const errorMessage =
      result.errorMessage ?? (result.failed ? 'unspecified infrastructure failure' : 'expected content absent');
    const key = JSON.stringify([kind, errorMessage]);
    const previous = errors.get(key);
    errors.set(key, { kind, errorMessage, count: (previous?.count ?? 0) + 1 });
  }

  // Includes blocked iterations (they still transferred billable bytes) but not hard failures; built from
  // sampleToCheck so even a --n 1 run gets a real measurement.
  const costEligible = sampleToCheck.filter((r) => !r.failed);
  const proxyBytesValues = costEligible.map((r) => r.proxyBytesTransferred).filter((v): v is number => v !== undefined);
  const proxyBytesTransferred = proxyBytesValues.length
    ? proxyBytesValues.reduce((sum, v) => sum + v, 0) / proxyBytesValues.length
    : null;

  const captchaSolvedValues = costEligible.map((r) => r.captchaSolved).filter((v): v is boolean => v !== undefined);
  const captchaSolveRate = captchaSolvedValues.length
    ? captchaSolvedValues.filter(Boolean).length / captchaSolvedValues.length
    : null;

  return {
    firstBatch: {
      isIsolatedColdStart: concurrency === 1,
      iterations: firstBatch.map((r) => ({
        sessionReadyMs: r.sessionReadyMs,
        navigationMs: r.navigationMs,
        fullRoundTripMs: r.fullRoundTripMs,
        failed: r.failed,
        blocked: r.blocked,
        errorMessage: r.errorMessage,
      })),
    },
    navigationModel: results[0]?.navigationModel ?? 'client',
    sessionReady: computeStats(completed.map((r) => r.sessionReadyMs)),
    navigation: computeStats(completed.map((r) => r.navigationMs)),
    fullRoundTrip: computeStats(completed.map((r) => r.fullRoundTripMs)),
    failureRate,
    blockedRate,
    bypassRate,
    sampleSize: n,
    browserVersion: completed[0]?.browserVersion,
    allFailed,
    sampleErrorMessage,
    diagnosticErrors: [...errors.values()],
    proxyBytesTransferred,
    captchaSolveRate,
  };
}

export { computeCost, proxyCostUnknown, resolveHourlyRate, type PricingEntry } from '../../shared/session-pricing.js';
