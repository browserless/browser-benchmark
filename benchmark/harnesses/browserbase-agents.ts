// Track 2 autonomous-hosted harness for Browserbase's Agents API — its own model reasons internally.
import { sleep } from './poll.js';
import { computeBrowserSessionCostUsd } from './session-cost.js';
import { elapsed, timeoutResult } from './timing.js';
import { promptWithStartingUrl } from './_shared.js';
import type { Harness } from './types.js';

const TERMINAL_SUCCESS = new Set(['COMPLETED']);
const TERMINAL_FAILURE = new Set(['FAILED', 'STOPPED', 'TIMED_OUT', 'PAUSED']);
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;

export async function stopBrowserbaseRun(runId: string): Promise<void> {
  const response = await fetch(`https://api.browserbase.com/v1/agents/runs/${encodeURIComponent(runId)}/stop`, {
    method: 'POST',
    headers: { 'X-BB-API-Key': process.env.BROWSERBASE_API_KEY! },
  });
  if (!response.ok && response.status !== 409) throw new Error(`Browserbase stop failed: ${response.status}`);
}

// The default result schema is { summary, stepsTaken, taskDuration }; the answer is the summary. Any other
// shape is kept whole so the row still shows what came back.
export function browserbaseAnswer(result: Record<string, unknown> | string | undefined | null): string | undefined {
  if (!result) return undefined;
  if (typeof result === 'string') return result;
  return typeof result.summary === 'string' ? result.summary : JSON.stringify(result);
}

export const browserbaseAgentsHarness: Harness = {
  name: 'browserbase-agents-api',
  envKeys: ['BROWSERBASE_API_KEY'],
  pricingProvider: 'browserbase',
  category: 'autonomous-hosted',
  timeoutSafety: 'provider-stop',
  runTask: async (task, signal) => {
    const start = Date.now();
    const { Browserbase } = await import('@browserbasehq/sdk');
    const bb = new Browserbase({ apiKey: process.env.BROWSERBASE_API_KEY! });
    let runId: string | undefined;
    let stopOnAbort: (() => void) | undefined;

    try {
      let run = await bb.agents.runs.create({ task: promptWithStartingUrl(task) }, { signal });
      runId = run.runId;
      stopOnAbort = () => void stopBrowserbaseRun(runId!).catch(() => undefined);
      signal?.addEventListener('abort', stopOnAbort, { once: true });
      while (!TERMINAL_SUCCESS.has(run.status) && !TERMINAL_FAILURE.has(run.status)) {
        if (Date.now() - start > POLL_TIMEOUT_MS) {
          await stopBrowserbaseRun(run.runId);
          return timeoutResult(start);
        }
        await sleep(POLL_INTERVAL_MS, signal);
        run = await bb.agents.runs.retrieve(run.runId, { signal });
      }

      const success = TERMINAL_SUCCESS.has(run.status);
      if (run.status === 'PAUSED') await stopBrowserbaseRun(run.runId);
      return {
        success,
        executionTimeS: elapsed(start),
        stepsTaken: typeof run.result?.stepsTaken === 'number' ? run.result.stepsTaken : undefined,
        errorType: success ? 'none' : run.status === 'TIMED_OUT' ? 'timeout' : 'agent-error',
        errorMessage: run.status === 'PAUSED' ? 'agent paused awaiting caller input' : run.cause?.message,
        providerRunId: run.runId,
        output: browserbaseAnswer(run.result),
        // Estimated: the run's own duration at Browserbase's published browser-hour rate. Agent runs come from the
        // plan's monthly allocation with no published per-run price, so the task's total stays unknown.
        browserSessionCostUsd:
          typeof run.result?.taskDuration === 'number' && run.result.taskDuration >= 0
            ? computeBrowserSessionCostUsd('browserbase', run.result.taskDuration / 1000)
            : undefined,
      };
    } catch (err) {
      // Without this check, the AbortError could race withTimeout's synthetic timeout result and surface
      // as a misleading agent-error instead of the timeout it actually is.
      if (signal?.aborted) {
        // Await the provider stop as well as the fire-and-forget abort hook, so the adapter does not report
        // a safely stopped timeout before Browserbase has accepted the cancellation request.
        if (runId) await stopBrowserbaseRun(runId);
        return timeoutResult(start);
      }
      throw err;
    } finally {
      if (stopOnAbort) signal?.removeEventListener('abort', stopOnAbort);
    }
  },
};
