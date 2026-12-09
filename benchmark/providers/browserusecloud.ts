// Track 1 adapter for Browser Use Cloud — raw session create/teardown; proxyCountryCode: null disables
// the residential proxy (Browser Use API v4; default is `"us"`, a US residential proxy).
import { fetchJsonOrThrow, fetchOrThrow, retryOnRateLimit } from './_shared.js';
import { CLEANUP_TIMEOUT_MS, withTimeout } from './runner.js';
import type { Provider } from './types.js';

const CAPTCHA_SWITCH_TIMEOUT_MS = 10_000;

// Browser Use solves CAPTCHAs by default. The create-time `solveCaptchas: false` returns 422 for some US projects,
// so the `none` tier turns the solver off with the documented browser-level CDP command instead, which applies to
// every tab. Its time is reported as setup overhead so it doesn't count toward session start-up.
async function disableCaptchaSolver(cdpUrl: string): Promise<void> {
  const ws = new WebSocket(cdpUrl);
  type Reply = { id?: number; result?: { enabled?: boolean }; error?: { message?: string } };
  const reply = new Promise<Reply>((resolve, reject) => {
    ws.addEventListener('open', () =>
      ws.send(JSON.stringify({ id: 1, method: 'BrowserUse.setCaptchaSolverEnabled', params: { enabled: false } })),
    );
    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Reply;
        if (msg.id === 1) resolve(msg);
      } catch {
        // Not a CDP reply; keep waiting.
      }
    });
    ws.addEventListener('error', () => reject(new Error('CDP connection failed')));
    ws.addEventListener('close', () => reject(new Error('CDP connection closed before a reply')));
  });
  try {
    const msg = await withTimeout(
      reply,
      CAPTCHA_SWITCH_TIMEOUT_MS,
      `BrowserUse.setCaptchaSolverEnabled exceeded ${CAPTCHA_SWITCH_TIMEOUT_MS}ms`,
    );
    if (msg.error) throw new Error(msg.error.message ?? 'unknown error');
    if (msg.result?.enabled !== false) throw new Error('solver still reported enabled');
  } finally {
    ws.close();
  }
}

function stopBrowser(id: string): Promise<void> {
  return fetchOrThrow(
    `https://api.browser-use.com/api/v4/browsers/${id}`,
    {
      method: 'PATCH',
      headers: { 'X-Browser-Use-API-Key': process.env.BROWSER_USE_API_KEY!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'stop' }),
    },
    'browserusecloud',
  );
}

// Stops a session whose setup failed, so it doesn't bill until Browser Use's own timeout. Retried and bounded like
// the runner's teardown; a stop that still fails is logged, and the caller keeps its original setup error.
async function stopAfterFailedSetup(id: string): Promise<void> {
  try {
    await retryOnRateLimit(() =>
      withTimeout(stopBrowser(id), CLEANUP_TIMEOUT_MS, `session stop exceeded ${CLEANUP_TIMEOUT_MS}ms`),
    );
  } catch (err) {
    console.error(
      'browserusecloud: failed to stop session after setup failed:',
      err instanceof Error ? err.message : err,
    );
  }
}

export const browserusecloud: Provider = {
  name: 'browserusecloud',
  envKeys: ['BROWSER_USE_API_KEY'],
  // Matches pricing.json's assumed_plan (Dev, 25 concurrent) — keep the two in sync, they describe the same account.
  maxConcurrent: 25,
  setup: async ({ stealth }) => {
    const data = await fetchJsonOrThrow<{ id?: string; cdpUrl?: string }>(
      'https://api.browser-use.com/api/v4/browsers',
      {
        method: 'POST',
        headers: { 'X-Browser-Use-API-Key': process.env.BROWSER_USE_API_KEY!, 'Content-Type': 'application/json' },
        body: JSON.stringify(stealth === 'none' ? { proxyCountryCode: null } : {}),
      },
      'browserusecloud',
    );
    if (!data.id || !data.cdpUrl) {
      if (data.id) await stopAfterFailedSetup(data.id);
      throw new Error('Browser Use session create returned no id or cdpUrl');
    }
    let setupOverheadMs: number | undefined;
    if (stealth === 'none') {
      // A session that still solves CAPTCHAs isn't a no-stealth run, so a failed switch fails the iteration
      // rather than producing a mislabelled row.
      const switchStart = Date.now();
      try {
        await disableCaptchaSolver(data.cdpUrl);
      } catch (err) {
        await stopAfterFailedSetup(data.id);
        throw new Error(
          `could not turn off Browser Use CAPTCHA solving for the none tier: ${err instanceof Error ? err.message : err}`,
          { cause: err },
        );
      }
      setupOverheadMs = Date.now() - switchStart;
    }
    return { browserWSEndpoint: data.cdpUrl, stealthTier: stealth, sessionId: data.id, setupOverheadMs };
  },
  teardown: (session) => stopBrowser(String(session.sessionId)),
};
