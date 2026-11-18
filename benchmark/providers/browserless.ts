// Track 1 adapter for Browserless — raw WSS for `none`; BAP (typed client over BrowserQL) for `full`, timed
// client-side like every other provider's puppeteer-core calls so its figures stay comparable.
import Browserless, { type Browser as BapBrowser } from '@browserless.io/bap-ts';
import puppeteer from 'puppeteer-core';
import { browserlessWsUrl } from '../browserless-endpoint.js';
import { retryOnRateLimit } from './_shared.js';
import type { Provider } from './types.js';
import {
  runSingleIteration,
  waitForContent,
  withTimeout,
  CLEANUP_TIMEOUT_MS,
  PROTOCOL_TIMEOUT_MS,
  STEALTH_DEADLINES,
  TimeoutError,
  type IterationResult,
} from './runner.js';

const API_KEY = process.env.BROWSERLESS_API_KEY;

// blockAds/blockConsentModals prevent cookie banners from failing containsText and misreading as `blocked`.
// Proxy set via connect-level params, not BAP's typed page.proxy() mutation — that call demonstrably
// doesn't take effect in time for solve() (observed failure on a real datadome target).
// Sticky keeps the page and CAPTCHA solver on the same exit IP; each iteration still creates a fresh session.
const STEALTH_CONNECTION_PARAMS =
  'humanlike=true&blockAds=true&blockConsentModals=true&proxy=residential&proxyCountry=US&proxySticky=true';

// Per-operation RPC timeout, the BAP equivalent of the puppeteer-core protocolTimeout every CDP provider gets.
// The dial gets the same bound: a BrowserQL endpoint under load can hold the upgrade open while it queues,
// and an unbounded dial would hang the whole run instead of failing one iteration.
const BAP_CALL_TIMEOUT_MS = PROTOCOL_TIMEOUT_MS;
// Inside the shared content window, how long to poll for expected text before checking for a challenge
// again — so a challenge that appears after domcontentloaded still gets solved within the same budget a
// provider-side solver has.
const SOLVE_RECHECK_MS = 5_000;
// Same deadlines as every other provider's full-stealth iteration.
const { navigationMs: NAVIGATION_TIMEOUT_MS, contentMs: CONTENT_WINDOW_MS } = STEALTH_DEADLINES.full;
export const BROWSERLESS_RECOVERY_POLICY = {
  version: 4,
  navigationTimeoutMs: NAVIGATION_TIMEOUT_MS,
  navigationTimeoutRecoverable: false,
  contentWindowMs: CONTENT_WINDOW_MS,
  solveInsideContentWindow: true,
  solveRecheckMs: SOLVE_RECHECK_MS,
  maxSuccessfulSolves: 1,
  cleanupErrorsAffectOutcome: false,
} as const;

type BapPage = Awaited<ReturnType<BapBrowser['newPage']>>;

// How long the session survives with no client connected, once reconnect() is called. Every connection is
// closed before browser.close(), so this only bounds a session leaked by a crashed run.
const RECONNECT_GRACE_MS = 5_000;

/**
 * Counts proxy bandwidth the same way the shared CDP path does for every other provider (summed
 * Network.loadingFinished encodedDataLength), over a CDP connection to this same live session obtained
 * from BrowserQL's reconnect(). BQL keeps driving the page; the CDP connection only listens.
 * Replaceable so tests can run without a live session.
 */
export const bandwidthProbe = {
  async attach(page: BapPage): Promise<{ bytes: () => number; detach: () => Promise<void> }> {
    const { browserWSEndpoint } = await page.reconnect({ timeout: RECONNECT_GRACE_MS });
    if (!browserWSEndpoint) throw new Error('reconnect() returned no browserWSEndpoint');
    // reconnect() omits the token from the URL it returns.
    const endpoint = new URL(browserWSEndpoint);
    if (!endpoint.searchParams.has('token')) endpoint.searchParams.set('token', API_KEY ?? '');
    const cdp = await puppeteer.connect({
      browserWSEndpoint: endpoint.toString(),
      protocolTimeout: PROTOCOL_TIMEOUT_MS,
    });
    try {
      const [cdpPage] = await cdp.pages();
      if (!cdpPage) throw new Error('reconnected session has no page target');
      const session = await cdpPage.createCDPSession();
      await session.send('Network.enable');
      let bytes = 0;
      session.on('Network.loadingFinished', (event) => {
        bytes += event.encodedDataLength;
      });
      return { bytes: () => bytes, detach: () => cdp.disconnect() };
    } catch (err) {
      await cdp.disconnect().catch(() => {});
      throw err;
    }
  },
};

export const browserless: Provider = {
  name: 'browserless',
  envKeys: ['BROWSERLESS_API_KEY'],
  setup: async ({ stealth }) => ({
    browserWSEndpoint: browserlessWsUrl(`/?token=${API_KEY}`),
    stealthTier: stealth,
  }),
  runIteration: async ({ stealth, target }) => {
    // No real stealth flow for `none` — reuse the shared CDP path via the plain WSS session above.
    if (stealth !== 'full') return runSingleIteration(browserless, { stealth, target });

    const fullRoundTripStart = Date.now();
    let sessionReadyMs = NaN;
    let navigationMs = NaN;
    let failed = false;
    let blocked = false;
    // false (not undefined) once solve() has run — only true on a confirmed solve.found && solve.solved;
    // stays undefined only if solve() never ran.
    let captchaSolved: boolean | undefined;
    let errorMessage: string | undefined;
    let browser: BapBrowser | undefined;
    let proxyBytesTransferred: number | undefined;
    let probe: Awaited<ReturnType<typeof bandwidthProbe.attach>> | undefined;
    // Attaching and detaching the bandwidth listener is benchmark instrumentation, not session time a customer
    // would see, so it's kept out of fullRoundTripMs.
    let probeOverheadMs = 0;

    try {
      const sessionReadyStart = Date.now();
      browser = Browserless.connect({
        browserWSEndpoint: browserlessWsUrl(`/stealth/bql?${STEALTH_CONNECTION_PARAMS}`),
        token: API_KEY,
        timeout: BAP_CALL_TIMEOUT_MS,
        connectTimeout: BAP_CALL_TIMEOUT_MS,
      });
      // newPage() is the dial, so it gets the runner's shared rate-limit retry on connect.
      const bapBrowser = browser;
      const page = await retryOnRateLimit(() => bapBrowser.newPage());
      sessionReadyMs = Date.now() - sessionReadyStart;

      // Attached after sessionReadyMs and before navigation, like the shared CDP path. A failure leaves the
      // bytes unmeasured (cost unknown), not zero, and doesn't fail the iteration.
      // Bounded like the BQL dial: a stalled CDP upgrade must not hang the run.
      const probeStart = Date.now();
      const attaching = bandwidthProbe.attach(page);
      try {
        probe = await withTimeout(
          attaching,
          BAP_CALL_TIMEOUT_MS,
          `bandwidth listener attach exceeded ${BAP_CALL_TIMEOUT_MS}ms`,
        );
      } catch (err) {
        // A listener that connects after the timeout is closed as soon as it arrives.
        attaching.then((late) => late.detach()).catch(() => {});
        console.error('browserless: failed to attach bandwidth listener:', err instanceof Error ? err.message : err);
      }
      probeOverheadMs += Date.now() - probeStart;

      // Same deadline and outcome as every other provider's goto(): a timeout here is a failure.
      // domContentLoaded, not load/networkIdle — these targets keep beacons/lazy media in flight for
      // minutes, burning proxy bandwidth for no benefit.
      const navigationStart = Date.now();
      await page.goto(target.url, { waitUntil: 'domContentLoaded', timeout: NAVIGATION_TIMEOUT_MS });
      navigationMs = Date.now() - navigationStart;

      // Solving shares the content window other providers' own solvers work inside, rather than getting
      // time of its own. wait:false so a page with no challenge doesn't park on solve's challenge wait.
      const contentDeadline = Date.now() + CONTENT_WINDOW_MS;
      let solveNote = 'no-challenge-detected';
      let challengeUnsolved = false;
      let reachedContent = false;
      while (!reachedContent && !challengeUnsolved) {
        const remainingMs = contentDeadline - Date.now();
        if (remainingMs <= 0) break;
        // Once a challenge is solved, never pay for another solve in the same session.
        if (!captchaSolved) {
          let solve: Awaited<ReturnType<typeof page.solve>>;
          try {
            solve = await withTimeout(
              page.solve({ wait: false }),
              remainingMs,
              `challenge solve exceeded the ${CONTENT_WINDOW_MS}ms content window`,
            );
          } catch (error) {
            if (!(error instanceof TimeoutError)) throw error;
            solveNote = error.message;
            break;
          }
          captchaSolved = Boolean(solve.found && solve.solved);
          if (solve.found) {
            challengeUnsolved = !solve.solved;
            solveNote = `found,solved=${solve.solved}`;
          }
          if (solve.error) solveNote += ` solve.error=${solve.error}`;
          if (challengeUnsolved) break;
        }
        const pollMs = Math.max(0, Math.min(SOLVE_RECHECK_MS, contentDeadline - Date.now()));
        reachedContent = await waitForContent(page, target.containsText, { timeoutMs: pollMs });
      }

      if (challengeUnsolved) {
        blocked = true;
        errorMessage = `captcha challenge remained unsolved (bql ${solveNote})`;
      } else if (!reachedContent) {
        blocked = true;
        errorMessage = `expected content absent after ${CONTENT_WINDOW_MS}ms: "${target.containsText}" (bql ${solveNote})`;
      }

      // browser.close() owns page cleanup in finally. Cleanup must not turn verified content into a failure.
    } catch (err) {
      failed = true;
      errorMessage = err instanceof Error ? err.message : String(err);
    } finally {
      // Read before detaching so late events can't change it, and detach before close so nothing holds the
      // session open past browser.close().
      if (probe) {
        proxyBytesTransferred = probe.bytes();
        const detachStart = Date.now();
        try {
          await withTimeout(
            probe.detach(),
            CLEANUP_TIMEOUT_MS,
            `bandwidth listener detach exceeded ${CLEANUP_TIMEOUT_MS}ms`,
          );
        } catch (err) {
          console.error('browserless: failed to detach bandwidth listener:', err instanceof Error ? err.message : err);
        }
        probeOverheadMs += Date.now() - detachStart;
      }
      if (browser) {
        try {
          await withTimeout(browser.close(), CLEANUP_TIMEOUT_MS, `browser.close() exceeded ${CLEANUP_TIMEOUT_MS}ms`);
        } catch (err) {
          console.error('browserless: failed to close BAP session:', err instanceof Error ? err.message : err);
        }
      }
    }

    const result: IterationResult = {
      sessionReadyMs,
      navigationMs,
      fullRoundTripMs: Date.now() - fullRoundTripStart - probeOverheadMs,
      failed,
      blocked,
      errorMessage,
      navigationModel: 'client',
      captchaSolved,
      proxyBytesTransferred,
    };
    return result;
  },
};
