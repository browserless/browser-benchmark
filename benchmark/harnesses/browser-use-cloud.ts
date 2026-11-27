// Track 2 autonomous-hosted harness for Browser Use Cloud — its own model reasons internally.
import { elapsed, timeoutResult } from './timing.js';
import { promptWithStartingUrl } from './_shared.js';
import type { Harness } from './types.js';
import type { TaskResult } from '../../shared/results-schema.js';

interface SessionCosts {
  totalCostUsd?: string | number | null;
  browserCostUsd?: string | number | null;
  proxyCostUsd?: string | number | null;
}

function usd(value: SessionCosts[keyof SessionCosts]): number | undefined {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;
}

// Browser Use reports each session's charge itself: model, browser time and proxy, totalled. The browser part
// (browser time plus proxy) is kept separately so it lines up with the other harnesses' browser-session cost.
export function browserUseCosts(
  session: SessionCosts,
): Pick<TaskResult, 'browserSessionCostUsd' | 'providerTotalCostUsd'> {
  const browser = usd(session.browserCostUsd);
  const proxy = usd(session.proxyCostUsd);
  return {
    browserSessionCostUsd: browser !== undefined && proxy !== undefined ? browser + proxy : undefined,
    providerTotalCostUsd: usd(session.totalCostUsd),
  };
}

export const browserUseAgentHarness: Harness = {
  name: 'browser-use-cloud',
  envKeys: ['BROWSER_USE_API_KEY'],
  pricingProvider: 'browserusecloud',
  category: 'autonomous-hosted',
  timeoutSafety: 'provider-stop',
  runTask: async (task, signal) => {
    const start = Date.now();
    const { BrowserUse } = await import('browser-use-sdk/v3');
    const client = new BrowserUse();
    const run = client.run(promptWithStartingUrl(task));
    const stopOnAbort = () => {
      const sessionId = run.sessionId;
      if (sessionId) void client.sessions.stop(sessionId).catch(() => undefined);
    };
    signal?.addEventListener('abort', stopOnAbort, { once: true });
    const result = await run;
    signal?.removeEventListener('abort', stopOnAbort);
    const executionTimeS = elapsed(start);
    // Re-read the ended session so its costs are final; the polled result can predate the last charges.
    // Timed after executionTimeS, so the extra request doesn't count toward the task's time.
    const costs = browserUseCosts(await client.sessions.get(result.id).catch(() => result));
    // Our abort stops the session, which also reads as `stopped`: report it as the timeout it is, not a finished run.
    if (signal?.aborted)
      return timeoutResult(start, { stepsTaken: result.stepCount, providerRunId: result.id, ...costs });
    // A run that finished (stopped, or idle after the task) goes to the judge, which scores the answer against
    // ground truth like every other harness; isTaskSuccessful is the agent's own claim, not the verdict.
    const finished = result.status === 'stopped' || result.status === 'idle';
    return {
      success: finished,
      executionTimeS,
      stepsTaken: result.stepCount,
      errorType: result.status === 'timed_out' ? 'timeout' : finished ? 'none' : 'agent-error',
      errorMessage: finished ? undefined : `session ended with status ${result.status}`,
      providerRunId: result.id,
      sessionRecordingUrl: result.recordingUrls?.[0] || undefined,
      output: typeof result.output === 'string' ? result.output : JSON.stringify(result.output),
      ...costs,
    } satisfies TaskResult;
  },
};
