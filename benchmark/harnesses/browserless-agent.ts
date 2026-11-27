// Track 2 autonomous-hosted harness for the Browserless hosted agent, driven through its documented Agent Run API
// (POST /agent/run, then GET /agent/run/{id} until a terminal status). Browserless runs the model server-side.
import { browserlessHttpUrl } from '../browserless-endpoint.js';
import { computeBrowserSessionCostUsd } from './session-cost.js';
import { sleep } from './poll.js';
import { fetchWithRateLimitRetry, type FetchImpl, type RateLimitRetryOptions } from './rate-limit.js';
import { elapsed, timeoutResult } from './timing.js';
import { promptWithStartingUrl } from './_shared.js';
import type { Harness } from './types.js';
import type { TaskResult } from '../../shared/results-schema.js';

const TERMINAL = new Set(['succeeded', 'failed', 'timed_out', 'stopped']);
const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;
// Browser time the run's own timestamps don't show: one 30-second unit covers the browser's startup and teardown,
// which Browserless bills on top of the run.
export const BROWSER_SETUP_ALLOWANCE_S = 30;

interface AgentRun {
  id: string;
  status: string;
  data?: Record<string, unknown> | null;
  error?: string | null;
  actions?: unknown[];
}

export type { FetchImpl } from './rate-limit.js';

function runUrl(runId?: string): string {
  const path = runId ? `/agent/run/${encodeURIComponent(runId)}` : '/agent/run';
  return browserlessHttpUrl(`${path}?token=${encodeURIComponent(process.env.BROWSERLESS_API_KEY ?? '')}`);
}

// The answer text by default; a non-default result shape is kept whole so the row still shows what came back.
function answerOf(data: AgentRun['data']): string | undefined {
  if (!data) return undefined;
  return typeof data.answer === 'string' ? data.answer : JSON.stringify(data);
}

// A cancel usually runs after the runner's deadline has aborted the task, inside its 3-second grace period
// (TIMEOUT_GRACE_MS in run-agentic.ts). These retries wait at most 0.75 seconds in total, so a rate-limited cancel
// still settles in time for its outcome, cost and any warning to reach the timeout row.
export const CANCEL_RATE_LIMIT: RateLimitRetryOptions = { retries: 2, baseDelayMs: 250, maxDelayMs: 500 };

// Cancels an active run; 409 means it already finished, which is the state a stop is trying to reach.
export async function stopBrowserlessRun(
  runId: string,
  fetchImpl: FetchImpl = fetch,
  rateLimit: RateLimitRetryOptions = CANCEL_RATE_LIMIT,
): Promise<void> {
  const response = await fetchWithRateLimitRetry(fetchImpl, runUrl(runId), { method: 'DELETE' }, rateLimit);
  if (!response.ok && response.status !== 409) throw new Error(`Browserless agent stop failed: ${response.status}`);
}

export async function runBrowserlessAgentTask(
  task: Parameters<Harness['runTask']>[0],
  signal: AbortSignal | undefined,
  fetchImpl: FetchImpl = fetch,
  {
    intervalMs = POLL_INTERVAL_MS,
    timeoutMs = POLL_TIMEOUT_MS,
    rateLimit,
  }: { intervalMs?: number; timeoutMs?: number; rateLimit?: RateLimitRetryOptions } = {},
): Promise<TaskResult> {
  const start = Date.now();
  // Browserless bills from when it accepts the run, so a rate-limited create's wait counts toward executionTimeS
  // but not the session cost; nothing is billed before acceptance. Browser time is the whole charge: the model's
  // tokens aren't billed (the run's own `units` field is informational), so the session cost is the task's total.
  let billedFrom: number | undefined;
  const cost = () => {
    if (billedFrom === undefined) return {};
    const usd = computeBrowserSessionCostUsd('browserless', elapsed(billedFrom) + BROWSER_SETUP_ALLOWANCE_S);
    return { browserSessionCostUsd: usd, providerTotalCostUsd: usd };
  };
  let runId: string | undefined;
  let stopOnAbort: (() => void) | undefined;

  // Leaves a run that may still be active by cancelling it. If the cancel fails, the run is reported as a
  // timeout, the result the runner treats as unsafe, so it starts no further paid trial while this one may run.
  const abandon = async (
    errorType: 'agent-error' | 'timeout',
    errorMessage: string | undefined,
    stepsTaken?: number,
  ): Promise<TaskResult> => {
    let stopFailure: string | undefined;
    try {
      await stopBrowserlessRun(runId!, fetchImpl);
    } catch (stopError) {
      stopFailure = stopError instanceof Error ? stopError.message : String(stopError);
    }
    // Priced after the cancel attempt, so the cost covers the same elapsed time as executionTimeS.
    const extra = { stepsTaken, providerRunId: runId, ...cost() };
    if (stopFailure !== undefined) {
      return timeoutResult(start, {
        ...extra,
        errorMessage: `${errorMessage ?? 'run abandoned'}; ${stopFailure}, so the run may still be active`,
      });
    }
    if (errorType === 'timeout') return timeoutResult(start, { ...extra, errorMessage });
    return { success: false, executionTimeS: elapsed(start), errorType, errorMessage, ...extra };
  };

  // Browserless accepted a run but gave no usable ID, so it may be running with nothing to cancel it by.
  const unreachableRun = () =>
    timeoutResult(start, {
      errorMessage: 'run was created but its ID could not be read, so the run may still be active',
      ...cost(),
    });
  let creationAccepted = false;

  try {
    const created = await fetchWithRateLimitRetry(
      fetchImpl,
      runUrl(),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: promptWithStartingUrl(task) }),
        signal,
      },
      rateLimit,
    );
    if (!created.ok) {
      return {
        success: false,
        executionTimeS: elapsed(start),
        errorType: 'agent-error',
        errorMessage: `run creation failed: ${created.status} ${await created.text()}`,
      };
    }
    creationAccepted = true;
    billedFrom = Date.now();
    let run = (await created.json()) as AgentRun;
    if (typeof run.id !== 'string' || run.id === '') return unreachableRun();
    runId = run.id;
    stopOnAbort = () => void stopBrowserlessRun(runId!, fetchImpl).catch(() => undefined);
    signal?.addEventListener('abort', stopOnAbort, { once: true });

    while (!TERMINAL.has(run.status)) {
      if (Date.now() - start > timeoutMs) return abandon('timeout', undefined, run.actions?.length);
      await sleep(intervalMs, signal);
      const res = await fetchWithRateLimitRetry(fetchImpl, runUrl(runId), { signal }, rateLimit);
      if (!res.ok) {
        return abandon('agent-error', `status poll failed: ${res.status} ${await res.text()}`, run.actions?.length);
      }
      run = (await res.json()) as AgentRun;
    }

    // A succeeded run is handed to the judge, which scores the answer; the provider's own status is not the verdict.
    const finished = run.status === 'succeeded';
    return {
      success: finished,
      executionTimeS: elapsed(start),
      stepsTaken: run.actions?.length,
      errorType: finished ? 'none' : run.status === 'timed_out' ? 'timeout' : 'agent-error',
      errorMessage: finished ? undefined : (run.error ?? `run ended with status ${run.status}`),
      providerRunId: runId,
      output: answerOf(run.data),
      ...cost(),
    };
  } catch (err) {
    // Without this check, the AbortError could race withTimeout's synthetic timeout result and surface
    // as a misleading agent-error instead of the timeout it actually is.
    if (signal?.aborted) {
      // Await the provider stop as well as the fire-and-forget abort hook, so a timeout is only reported
      // once Browserless has accepted the cancellation.
      return runId ? abandon('timeout', undefined) : timeoutResult(start, cost());
    }
    // Errors only escape the loop before the run reached a terminal status, so a created run is still active.
    if (runId) return abandon('agent-error', err instanceof Error ? err.message : String(err));
    if (creationAccepted) return unreachableRun();
    throw err;
  } finally {
    if (stopOnAbort) signal?.removeEventListener('abort', stopOnAbort);
  }
}

export const browserlessAgentHarness: Harness = {
  name: 'browserless-agent',
  envKeys: ['BROWSERLESS_API_KEY'],
  pricingProvider: 'browserless',
  category: 'autonomous-hosted',
  timeoutSafety: 'provider-stop',
  runTask: (task, signal) => runBrowserlessAgentTask(task, signal),
};
