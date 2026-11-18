// Track 1 adapter for Driver — raw session create/teardown. Every Driver session is real Chrome on Driver's
// own hardware with ISP egress, so `none` is the plain hosted browser (Driver has no stealth-off baseline)
// and `full` adds its conservative stealth policy and CAPTCHA solver.
import { resolveProviderRegion } from '../provider-region.js';
import { fetchJsonOrThrow, fetchOrThrow, retryOnRateLimit } from './_shared.js';
import type { Provider, StealthTier } from './types.js';

const SESSION_URL = 'https://api.driver.dev/v1/browser/session';

// Only `hosted*` types, which Driver documents as its own machines. The adapter never asks for
// `consumer_distributed`, the people's-devices type of the Browser Cash API Driver grew out of.
const SESSION_BODY: Record<StealthTier, object> = {
  none: { type: 'hosted' },
  full: { type: 'hosted_stealth', captchaSolver: true },
};

// Ends a session whose teardown never runs. Driver bills bandwidth, not time, but an open session still
// holds one of the plan's concurrency slots until it stops (the default is an hour). The clock starts at
// create, so the cap has to outlast a worst-case full-stealth iteration: up to 5 min on a stalled create and 3 min of
// polling, ~5 min of rate-limit retries on connect, 90s per CDP call, a 60s navigation and 130s of content checks, and
// 15s of cleanup (about 18 minutes; a normal create returns in seconds). Twenty minutes covers that while still
// bounding a leaked slot.
const SESSION_DURATION_S = 1_200;
// Create normally blocks until Chrome is reachable; a `starting` answer has no cdpUrl yet and is polled.
// Driver's create gives up on its own after up to three minutes with a 504, and its docs ask for a client timeout
// of at least that (docs.driver.dev/docs/sessions/create, 2026-11-04). CREATE_TIMEOUT_MS sits well past that
// server deadline, so it only ends a dead connection: aborting a create Driver had already accepted would lose
// the sessionId and leave the session holding a concurrency slot until its duration cap.
const CREATE_TIMEOUT_MS = 300_000;
// One budget for polling a `starting` session, starting once create returns; every poll is aborted at it.
const START_POLL_INTERVAL_MS = 1_000;
const START_TIMEOUT_MS = 180_000;
// Bounds each DELETE that stops a session after a failed start. Matches the runner's CLEANUP_TIMEOUT_MS.
const STOP_TIMEOUT_MS = 15_000;

interface DriverSession {
  sessionId?: string;
  status?: string;
  cdpUrl?: string | null;
}

// Indirection so tests can skip the poll wait.
export const driverClock = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};

function headers(): Record<string, string> {
  return { Authorization: `Bearer ${process.env.DRIVER_API_KEY!}`, 'Content-Type': 'application/json' };
}

function sessionUrl(sessionId: string): string {
  return `${SESSION_URL}?sessionId=${encodeURIComponent(sessionId)}`;
}

async function stopSession(sessionId: string, signal?: AbortSignal): Promise<void> {
  await fetchOrThrow(sessionUrl(sessionId), { method: 'DELETE', headers: headers(), signal }, 'driver');
}

// Aborts a request at the start-up deadline (at least 1ms, so an expired deadline still fails fast).
function untilDeadline(deadline: number): AbortSignal {
  return AbortSignal.timeout(Math.max(1, deadline - Date.now()));
}

export const driver: Provider = {
  name: 'driver',
  envKeys: ['DRIVER_API_KEY'],
  // Matches pricing.json's assumed_plan (Start, 5 concurrent) — keep the two in sync, they describe the same account.
  maxConcurrent: 5,
  // A country, not a region: Driver places the machine, its ISP egress and the browser locale in it.
  providerRegion: () => resolveProviderRegion('driver'),
  setup: async ({ stealth }) => {
    const country = resolveProviderRegion('driver');
    let session = await fetchJsonOrThrow<DriverSession>(
      SESSION_URL,
      {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          ...SESSION_BODY[stealth],
          duration: SESSION_DURATION_S,
          ...(country ? { country: country.toUpperCase() } : {}),
        }),
        signal: AbortSignal.timeout(CREATE_TIMEOUT_MS),
      },
      'driver',
    );
    const sessionId = session.sessionId;
    if (!sessionId) throw new Error('Driver session create returned no sessionId');

    // The runner only tears down sessions setup returned, so any failure from here on stops this one first
    // rather than leaving it open (and holding a concurrency slot) until its duration cap.
    try {
      const deadline = Date.now() + START_TIMEOUT_MS;
      while (!session.cdpUrl && session.status === 'starting' && Date.now() < deadline) {
        await driverClock.sleep(START_POLL_INTERVAL_MS);
        session = await fetchJsonOrThrow<DriverSession>(
          sessionUrl(sessionId),
          { headers: headers(), signal: untilDeadline(deadline) },
          'driver',
        );
      }
      if (!session.cdpUrl) {
        throw new Error(`Driver session ${sessionId} has no cdpUrl (status ${session.status ?? 'unknown'})`);
      }
    } catch (err) {
      // Retried on 429 like the runner's teardown, since a session left open holds a concurrency slot. A failure
      // that survives the retries is logged, not thrown, so the start-up error stays the one reported.
      await retryOnRateLimit(() => stopSession(sessionId, AbortSignal.timeout(STOP_TIMEOUT_MS))).catch(
        (stopErr: unknown) => {
          console.error(
            `driver: failed to stop session ${sessionId} after a failed start:`,
            stopErr instanceof Error ? stopErr.message : stopErr,
          );
        },
      );
      throw err;
    }
    return { browserWSEndpoint: session.cdpUrl, stealthTier: stealth, sessionId };
  },
  teardown: async (session) => {
    await stopSession(session.sessionId as string);
  },
};
