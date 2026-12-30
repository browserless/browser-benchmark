// Track 1 adapter for Browserless — raw WSS for `none`; BAP (typed client over BrowserQL) for `full`, timed
// client-side like every other provider's puppeteer-core calls so its figures stay comparable.
import Browserless, { type Browser as BapBrowser } from '@browserless.io/bap-ts';
import { browserlessWsUrl } from '../browserless-endpoint.js';
import { retryOnRateLimit } from './_shared.js';
import type { Provider } from './types.js';
import {
  runSingleIteration,
  isInfrastructureHttpStatus,
  navigationDiagnostic,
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
const STEALTH_CONNECTION_PARAMS =
  'humanlike=true&blockAds=true&blockConsentModals=true&proxy=residential&proxyCountry=US';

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

// Bounds each raw CDP command the bandwidth listener sends.
const PROBE_COMMAND_TIMEOUT_MS = 10_000;

interface CdpMessage {
  id?: number;
  method?: string;
  sessionId?: string;
  params?: { encodedDataLength?: number };
  result?: Record<string, unknown>;
  error?: { message?: string };
}

/**
 * Counts proxy bandwidth the same way the shared CDP path does for every other provider (summed
 * Network.loadingFinished encodedDataLength), over a CDP connection to this same live session obtained
 * from BrowserQL's reconnect(). BQL keeps driving the page; the CDP connection only listens.
 *
 * Deliberately a raw WebSocket that attaches to the page and sends Network.enable, nothing else. A
 * puppeteer-core connection initialises every page it sees (Runtime, Page lifecycle, frame tracking), and
 * anti-bot scripts noticed it: with it attached, solved challenges on real targets never released content.
 * Replaceable so tests can run without a live session.
 */
export const bandwidthProbe = {
  async attach(page: BapPage): Promise<{ bytes: () => number | undefined; detach: () => Promise<void> }> {
    const { browserWSEndpoint } = await page.reconnect({ timeout: RECONNECT_GRACE_MS });
    if (!browserWSEndpoint) throw new Error('reconnect() returned no browserWSEndpoint');
    // reconnect() omits the token from the URL it returns.
    const endpoint = new URL(browserWSEndpoint);
    if (!endpoint.searchParams.has('token')) endpoint.searchParams.set('token', API_KEY ?? '');

    const ws = new WebSocket(endpoint.toString());
    const closed = new Promise<void>((resolve) => ws.addEventListener('close', () => resolve()));
    // A connection that closes before detach() missed bytes, so its total is unmeasured, not a low count.
    let detaching = false;
    let lostConnection = false;
    const detach = async () => {
      detaching = true;
      if (ws.readyState !== WebSocket.CLOSED) ws.close();
      await closed;
    };
    const pending = new Map<number, { resolve: (msg: CdpMessage) => void; reject: (err: Error) => void }>();
    let nextId = 0;
    let pageSessionId: string | undefined;
    let bytes = 0;
    ws.addEventListener('message', (event) => {
      let msg: CdpMessage;
      try {
        msg = JSON.parse(String(event.data)) as CdpMessage;
      } catch {
        return; // A frame that isn't CDP JSON carries nothing to count; never let it throw out of the listener.
      }
      if (msg.id !== undefined) {
        pending.get(msg.id)?.resolve(msg);
        pending.delete(msg.id);
      } else if (msg.method === 'Network.loadingFinished' && msg.sessionId === pageSessionId) {
        bytes += msg.params?.encodedDataLength ?? 0;
      }
    });
    ws.addEventListener('close', () => {
      if (!detaching) lostConnection = true;
      for (const { reject } of pending.values()) reject(new Error('CDP connection closed'));
      pending.clear();
    });
    const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) => {
      const id = ++nextId;
      const reply = new Promise<CdpMessage>((resolve, reject) => pending.set(id, { resolve, reject }));
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      return withTimeout(reply, PROBE_COMMAND_TIMEOUT_MS, `CDP ${method} exceeded ${PROBE_COMMAND_TIMEOUT_MS}ms`)
        .finally(() => pending.delete(id))
        .then((msg) => {
          if (msg.error) throw new Error(`CDP ${method} failed: ${msg.error.message ?? 'unknown error'}`);
          return msg.result ?? {};
        });
    };

    try {
      await new Promise<void>((resolve, reject) => {
        ws.addEventListener('open', () => resolve(), { once: true });
        ws.addEventListener('error', () => reject(new Error('CDP connection failed')), { once: true });
      });
      const { targetInfos } = (await send('Target.getTargets')) as {
        targetInfos?: { targetId: string; type: string }[];
      };
      const target = targetInfos?.find((info) => info.type === 'page');
      if (!target) throw new Error('reconnected session has no page target');
      const { sessionId } = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })) as {
        sessionId?: string;
      };
      if (!sessionId) throw new Error('Target.attachToTarget returned no sessionId');
      pageSessionId = sessionId;
      await send('Network.enable', {}, sessionId);
      // Read before detach(), so a socket that isn't open by then has already dropped, even if its close event
      // hasn't fired yet (readyState is CLOSING as soon as the server's close frame arrives).
      return { bytes: () => (lostConnection || ws.readyState !== WebSocket.OPEN ? undefined : bytes), detach };
    } catch (err) {
      await detach().catch(() => {});
      throw err;
    }
  },
};

export const browserless: Provider = {
  name: 'browserless',
  envKeys: ['BROWSERLESS_API_KEY'],
  launchArgsParameter: 'launch.args',
  setup: async ({ stealth, launchArgs }) => {
    // Default Track 1 connections stay on the historical token-only URL. The capability probe is the only
    // caller that passes launchArgs, encoded as Browserless's documented `launch` query parameter.
    const launchQuery =
      launchArgs && launchArgs.length > 0
        ? `&launch=${encodeURIComponent(JSON.stringify({ args: [...launchArgs] }))}`
        : '';
    return {
      browserWSEndpoint: browserlessWsUrl(`/?token=${API_KEY}${launchQuery}`),
      stealthTier: stealth,
    };
  },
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
      const response = await page.goto(target.url, {
        waitUntil: 'domContentLoaded',
        timeout: NAVIGATION_TIMEOUT_MS,
      });
      navigationMs = Date.now() - navigationStart;

      const status = response?.status ?? undefined;
      if (status !== undefined && isInfrastructureHttpStatus(status)) {
        throw new Error(
          `target navigation returned ${await navigationDiagnostic(page, status, response?.url ?? undefined)}`,
        );
      }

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
